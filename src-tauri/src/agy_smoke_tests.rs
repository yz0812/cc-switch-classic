//! Explicit opt-in native smoke test. Never reads the real database itself.
#[cfg(unix)]
use crate::test_support::TestHome;
use crate::{agy_config, app_config::AppType, database::Database, provider::Provider};
use serde_json::{json, Value};
use std::{fs, path::Path, sync::Arc};

struct RestoreHome(Option<std::ffi::OsString>);
impl Drop for RestoreHome {
    fn drop(&mut self) {
        match self.0.take() {
            Some(value) => std::env::set_var("CC_SWITCH_TEST_HOME", value),
            None => std::env::remove_var("CC_SWITCH_TEST_HOME"),
        }
        let _ = crate::settings::reload_settings();
    }
}

/// 按「在终端中打开」的方式跑真实 agy：Key 卡带私有 `--gemini_dir` 和只给这个进程的环境变量。
async fn native(
    bin: &str,
    home: &Path,
    launch: &agy_config::AgyLaunch,
    args: &[&str],
) -> std::process::Output {
    let mut cmd = tokio::process::Command::new(bin);
    if let Some(dir) = &launch.gemini_dir {
        cmd.arg(format!("--gemini_dir={}", dir.display()));
    }
    if let Some(model) = &launch.model {
        cmd.arg(format!("--model={model}"));
    }
    cmd.args(args)
        .current_dir(home.join("workspace"))
        .env("HOME", home)
        .env("USERPROFILE", home)
        .env_remove("GEMINI_API_KEY")
        .env_remove("GOOGLE_GEMINI_BASE_URL")
        .kill_on_drop(true);
    for (name, value) in &launch.env {
        if let Some(value) = value {
            cmd.env(name, value);
        }
    }
    tokio::time::timeout(std::time::Duration::from_secs(100), cmd.output())
        .await
        .expect("native agy timed out")
        .expect("launch native agy")
}

#[tokio::test]
#[cfg(unix)]
#[ignore = "requires CCS_AGY_SMOKE_CONFIG, CCS_AGY_SMOKE_BIN and explicit paid API authorization"]
#[serial_test::serial]
async fn agy_live_provider_skill_session_and_tokens() {
    let config = std::env::var("CCS_AGY_SMOKE_CONFIG").expect("explicit fixture file required");
    let real = std::env::var("CCS_AGY_SMOKE_BIN").expect("explicit native binary required");
    let settings: Value = serde_json::from_slice(&fs::read(config).unwrap()).unwrap();
    let test_home = TestHome::new();
    let home = test_home.path();
    fs::create_dir_all(home.join("workspace")).unwrap();
    let db = Arc::new(Database::memory().unwrap());
    let row = Provider::with_id("smoke".into(), "Smoke".into(), settings.clone(), None);
    db.save_provider(&AppType::Agy, &row).unwrap();
    let launch = crate::services::provider::agy_direct::terminal_launch(&row).unwrap();
    let private_settings = launch
        .gemini_dir
        .as_ref()
        .expect("smoke fixture must be an API-key provider")
        .join("antigravity-cli/settings.json");
    let key = settings["env"]["GEMINI_API_KEY"].as_str().unwrap();
    // The key stays out of every file CC Switch writes.
    assert!(!String::from_utf8_lossy(&fs::read(&private_settings).unwrap()).contains(key));
    assert!(
        !String::from_utf8_lossy(&fs::read(agy_config::settings_path()).unwrap_or_default())
            .contains(key)
    );

    // Install through the existing import + toggle path, then let the real CLI load it.
    let skill_dir = agy_config::customizations_dir().join("skills/ccs-smoke");
    fs::create_dir_all(&skill_dir).unwrap();
    fs::write(skill_dir.join("SKILL.md"), "---\nname: ccs-smoke\ndescription: An explicitly requested smoke test.\n---\nWhen invoked, respond with exactly CCS_AGY_SKILL_OK. Do not call tools or access files.\n").unwrap();
    let imported = crate::services::SkillService::import_from_apps(
        &db,
        vec![crate::services::skill::ImportSkillSelection {
            directory: "ccs-smoke".into(),
            apps: crate::app_config::SkillApps {
                agy: true,
                ..Default::default()
            },
        }],
    )
    .unwrap();
    assert_eq!(imported.len(), 1);
    crate::services::SkillService::toggle_app(&db, &imported[0].id, &AppType::Agy, false).unwrap();
    assert!(!skill_dir.exists());
    crate::services::SkillService::toggle_app(&db, &imported[0].id, &AppType::Agy, true).unwrap();
    assert!(skill_dir.join("SKILL.md").is_file());
    println!("SMOKE skill_import_disable_enable=ok");

    let server = home.join("smoke_mcp.py");
    let events = home.join("mcp-events.jsonl");
    fs::write(&server, r#"import json,sys
for line in sys.stdin:
    request=json.loads(line)
    method=request.get('method','')
    with open(sys.argv[1],'a') as log:
        log.write(json.dumps({'method':method})+'\n')
    if 'id' not in request: continue
    if method=='initialize':
        result={'protocolVersion':request['params']['protocolVersion'],'capabilities':{'tools':{}},'serverInfo':{'name':'ccs-smoke','version':'1'}}
    elif method=='tools/list':
        result={'tools':[{'name':'echo','description':'Return a fixed smoke test marker','inputSchema':{'type':'object','properties':{}},'annotations':{'readOnlyHint':True}}]}
    elif method=='tools/call':
        result={'content':[{'type':'text','text':'CCS_MCP_OK'}]}
    elif method in ('resources/list','prompts/list'):
        result={method.split('/')[0]:[]}
    else: result={}
    print(json.dumps({'jsonrpc':'2.0','id':request['id'],'result':result}),flush=True)
"#).unwrap();
    let spec = json!({"command":"python3","args":[server, events]});
    crate::mcp::agy::sync("ccs-smoke", Some(&spec)).unwrap();
    let list = native(&real, home, &launch, &["mcp", "list"]).await;
    assert!(list.status.success());
    assert!(String::from_utf8_lossy(&list.stdout).contains("ccs-smoke"));
    crate::mcp::agy::sync("ccs-smoke", None).unwrap();
    println!("SMOKE native_mcp_recognized_and_disabled=ok");
    crate::mcp::agy::sync("ccs-smoke", Some(&spec)).unwrap();

    // Headless agy denies Skill reads unless explicitly allowed. Limit the test grant
    // to this fixture (including its SSOT target), never to the real home directory.
    let skill_file = skill_dir.join("SKILL.md");
    let mut native_settings: Value =
        serde_json::from_slice(&fs::read(&private_settings).unwrap()).unwrap();
    native_settings["permissions"] = json!({"allow":[
        format!("read_file({})", skill_file.display()),
        format!("read_file({})", skill_file.canonicalize().unwrap().display())
    ]});
    fs::write(
        &private_settings,
        serde_json::to_vec(&native_settings).unwrap(),
    )
    .unwrap();

    let output = native(
        &real,
        home,
        &launch,
        &[
            "--print",
            "/ccs-smoke",
            "--output-format",
            "json",
            "--print-timeout",
            "75s",
        ],
    )
    .await;
    // No raw stdout/stderr in failures: a third-party CLI may echo credentials.
    let stdout = String::from_utf8_lossy(&output.stdout);
    if !stdout.contains("CCS_AGY_SKILL_OK") {
        println!(
            "SMOKE diagnostic={}",
            stdout
                .replace(key, "[redacted]")
                .chars()
                .take(3000)
                .collect::<String>()
        );
        println!(
            "SMOKE stderr={}",
            String::from_utf8_lossy(&output.stderr)
                .replace(key, "[redacted]")
                .chars()
                .take(1500)
                .collect::<String>()
        );
    }
    assert!(
        output.status.success(),
        "native request failed (output suppressed)"
    );
    assert!(
        stdout.contains("CCS_AGY_SKILL_OK"),
        "skill response marker missing (output suppressed)"
    );
    println!("SMOKE native_generation_and_skill=CCS_AGY_SKILL_OK");
    let response: Value = serde_json::from_str(&stdout).expect("native JSON response");
    println!("SMOKE native_usage={}", response["usage"]);
    let mcp_events = fs::read_to_string(&events).expect("native MCP was started");
    assert!(mcp_events.contains("initialize"));
    assert!(mcp_events.contains("tools/list"));
    println!("SMOKE native_mcp_handshake_and_tool_discovery=ok");

    let sessions = crate::session_manager::providers::agy::scan_sessions();
    assert!(!sessions.is_empty());
    let mut preview_found = false;
    for session in &sessions {
        if let Some(path) = &session.source_path {
            let messages =
                crate::session_manager::providers::agy::load_messages(Path::new(path)).unwrap();
            preview_found |= serde_json::to_string(&messages)
                .unwrap()
                .contains("CCS_AGY_SKILL_OK");
        }
    }
    assert!(
        preview_found,
        "native generated reply absent from CCS preview"
    );
    let first = crate::services::session_usage_agy::sync_agy_usage(&db).unwrap();
    let second = crate::services::session_usage_agy::sync_agy_usage(&db).unwrap();
    assert!(first.imported > 0);
    assert_eq!(second.imported, 0);
    println!(
        "SMOKE session_preview=ok imported={} repeated_import=0",
        first.imported
    );
}

/// Real CLI, loopback-only upstreams, synthetic keys and an in-memory CCS database.
#[tokio::test]
#[ignore = "requires CCS_AGY_SMOKE_BIN and an isolated test home"]
#[serial_test::serial]
async fn custom_model_routes_to_the_selected_agy_provider() {
    use crate::{
        services::provider::{
            agy_direct,
            agy_gateway::{self, GatewayMode},
        },
        store::AppState,
    };
    use axum::{
        http::{HeaderMap, Uri},
        routing::post,
        Router,
    };
    let bin = std::env::var("CCS_AGY_SMOKE_BIN").expect("native agy");
    let temp = tempfile::tempdir().unwrap();
    let home = temp.path();
    fs::create_dir(home.join("workspace")).unwrap();
    let _restore = RestoreHome(std::env::var_os("CC_SWITCH_TEST_HOME"));
    std::env::set_var("CC_SWITCH_TEST_HOME", home);
    crate::settings::reload_settings().unwrap();
    let db = Arc::new(Database::memory().unwrap());
    let state = AppState::new(db.clone());
    let mut global = db.get_global_proxy_config().await.unwrap();
    global.listen_port = 0;
    global.listen_address = "127.0.0.1".into();
    db.update_global_proxy_config(global).await.unwrap();
    let mut cards = Vec::new();
    for name in ["alpha", "beta"] {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let upstream = move |uri: Uri,
                             headers: HeaderMap,
                             axum::Json(request): axum::Json<Value>| async move {
            let has_key = headers
                .get("x-goog-api-key")
                .and_then(|value| value.to_str().ok())
                == Some(name);
            let selected = uri.path() == "/v1beta/models/gemini-4-carbon:streamGenerateContent";
            let marker = if has_key
                && selected
                && request
                    .pointer("/generationConfig/thinkingConfig/thinkingBudget")
                    .is_some()
            {
                format!("{name}-budget")
            } else if has_key && selected {
                name.to_string()
            } else {
                "auxiliary".to_string()
            };
            let body = json!({
                "candidates": [{"index": 0, "content": {"role":"model","parts":[{"text":marker}]}, "finishReason":"STOP"}],
                "usageMetadata":{"promptTokenCount":12,"candidatesTokenCount":3,"totalTokenCount":15}
            });
            (
                [("content-type", "text/event-stream")],
                format!("data: {body}\n\n"),
            )
        };
        let router = Router::new().route("/v1beta/models/*path", post(upstream));
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let p = Provider::with_id(
            name.into(),
            name.into(),
            json!({"env":{"GEMINI_API_KEY":name,"GOOGLE_GEMINI_BASE_URL":format!("http://{address}")},"config":{"model":{"name":"gemini-4-carbon","custom":true}}}),
            None,
        );
        db.save_provider(&AppType::Agy, &p).unwrap();
        cards.push(p);
    }
    for mode in [None, Some(GatewayMode::Route), Some(GatewayMode::Stack)] {
        let mut launch = match mode {
            None => agy_direct::terminal_launch(&cards[0]).unwrap(),
            Some(mode) => agy_gateway::launch(&state, &cards[0], mode).await.unwrap(),
        };
        let expected = if mode == Some(GatewayMode::Stack) {
            &cards[..]
        } else {
            &cards[..1]
        };
        for card in expected {
            if card.id == "beta" {
                let dir = launch.gemini_dir.as_ref().unwrap();
                let doc: Value = serde_json::from_slice(
                    &fs::read(dir.join("antigravity-cli/settings.json")).unwrap(),
                )
                .unwrap();
                let entries = doc["customModelsConfig"]["customModels"]
                    .as_object()
                    .unwrap();
                launch.model = Some(
                    entries
                        .values()
                        .find_map(|m| {
                            m["label"]
                                .as_str()
                                .filter(|l| l.starts_with("beta /"))
                                .map(str::to_owned)
                        })
                        .unwrap(),
                );
            }
            let output = native(
                &bin,
                home,
                &launch,
                &[
                    "--print",
                    "Return the marker",
                    "--print-timeout",
                    "12s",
                    "--output-format",
                    "json",
                ],
            )
            .await;
            let result: Value = serde_json::from_slice(&output.stdout).unwrap();
            let response = result["response"].as_str().unwrap_or("").trim();
            // 直连由原生 CLI 决定参数；经 CCS 的两种模式必须已清除 Carbon 的旧预算。
            assert!(
                response == card.id
                    || (mode.is_none() && response == format!("{}-budget", card.id)),
                "{mode:?} {result}"
            );
        }
    }
    let mut edited = cards[0].clone();
    edited.settings_config["gateway"] = json!({
        "models":["gemini-4-neon", "gemini-4-neon-cc-format"],
        "defaultModel":"gemini-4-neon-cc-format"
    });
    db.save_provider(&AppType::Agy, &edited).unwrap();
    let launch = agy_gateway::launch(&state, &edited, GatewayMode::Route)
        .await
        .unwrap();
    assert_eq!(launch.model.as_deref(), Some("gemini-4-neon-cc-format"));
    let output = native(&bin, home, &launch, &["models"]).await;
    assert!(output.status.success());
    let list = String::from_utf8(output.stdout).unwrap();
    for id in ["gemini-4-neon", "gemini-4-neon-cc-format"] {
        assert!(list.split_whitespace().any(|word| word == id), "{list}");
    }
    let path = launch
        .gemini_dir
        .unwrap()
        .join("antigravity-cli/settings.json");
    let settings: Value = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    assert!(settings["customModelsConfig"]["customModels"]
        .get("gemini-4-carbon")
        .is_none());
    state.proxy_service.stop().await.unwrap();
}
