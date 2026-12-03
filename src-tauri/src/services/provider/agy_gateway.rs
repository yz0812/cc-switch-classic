//! Per-terminal Antigravity routes share the local Gemini forwarder. A launch token
//! selects the default provider and mode without exposing upstream credentials.
use super::agy_direct;
use crate::{
    agy_config, app_config::AppType, database::Database, mode::stack::StackTarget,
    provider::Provider, proxy::ProxyError, store::AppState,
};
use serde::Deserialize;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{LazyLock, Mutex},
};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum GatewayMode {
    Route,
    Stack,
}

impl GatewayMode {
    pub(crate) fn dir(self, id: &str) -> PathBuf {
        let kind = match self {
            Self::Route => "route",
            Self::Stack => "stack",
        };
        agy_config::key_profiles_root().join(format!("@{kind}-{:x}", Sha256::digest(id.as_bytes())))
    }
}

type LaunchTokens = HashMap<(String, GatewayMode), String>;
static TOKENS: LazyLock<Mutex<LaunchTokens>> = LazyLock::new(Mutex::default);

fn eligible(p: &Provider) -> bool {
    !agy_direct::is_official(p)
        && p.settings_config
            .pointer("/env/GEMINI_API_KEY")
            .and_then(Value::as_str)
            .is_some_and(|key| !key.trim().is_empty())
}
/// 卡上标成自定义的上游模型 ID；内置显示名不进网关目录。
fn custom_model(p: &Provider) -> Option<String> {
    agy_config::custom_model_of(&p.settings_config)
}
/// 聚合目录里的稳定名字：只由卡的 ID 决定，改了卡上的模型，已打开的终端照样能用。
fn alias(id: &str) -> String {
    format!("ccs-agy-{:x}", Sha256::digest(id.as_bytes()))
}

pub(crate) async fn launch(
    state: &AppState,
    default: &Provider,
    mode: GatewayMode,
) -> Result<agy_config::AgyLaunch, String> {
    if !eligible(default) {
        return Err("Antigravity routing requires an API key".into());
    }
    let mut catalog = Map::new();
    let default_custom = custom_model(default);
    let mut pass_model = default_custom.is_some();
    let mut selected = agy_config::model_of(&default.settings_config);
    if mode == GatewayMode::Stack {
        for p in state
            .db
            .get_all_providers(&AppType::Agy)
            .map_err(|e| e.to_string())?
            .into_values()
            .filter(eligible)
        {
            if let Some(id) = custom_model(&p) {
                let key = alias(&p.id);
                let label = format!("{} / {id} [{}]", p.name, &key[8..16]);
                if p.id == default.id {
                    selected = Some(key.clone());
                    pass_model = true;
                }
                catalog.insert(key.clone(), agy_config::catalog_entry(&key, &label));
            }
        }
    } else {
        use crate::live::project::agy::{gateway_default_model, gateway_model_ids};
        let options = default
            .settings_config
            .get("gateway")
            .and_then(Value::as_object);
        let mut ids = gateway_model_ids(options);
        ids.retain(|id| agy_config::is_model_id(id));
        if let Some(id) = gateway_default_model(options, &ids) {
            selected = Some(id);
            pass_model = true;
        } else if let Some(id) = default_custom {
            ids.push(id);
        }
        for id in ids {
            catalog.insert(id.clone(), agy_config::catalog_entry(&id, &id));
        }
    }
    let info = state.proxy_service.start().await?;
    let origin = crate::services::proxy::proxy_origin(&info.address, info.port);
    let token = TOKENS
        .lock()
        .map_err(|_| "Antigravity gateway unavailable")?
        .entry((default.id.clone(), mode))
        .or_insert_with(|| uuid::Uuid::new_v4().to_string())
        .clone();
    agy_config::routed_launch(
        mode.dir(&default.id),
        format!("{origin}/agy"),
        token,
        selected,
        pass_model,
        Value::Object(catalog),
    )
    .map_err(|e| e.to_string())
}

pub(crate) fn resolve(
    db: &Database,
    token: &str,
    requested: &str,
) -> Result<StackTarget, ProxyError> {
    let (default, mode) = TOKENS
        .lock()
        .map_err(|_| ProxyError::Internal("Antigravity gateway unavailable".into()))?
        .iter()
        .find_map(|(scope, value)| (value == token).then(|| scope.clone()))
        .ok_or_else(|| ProxyError::AuthError("Invalid Antigravity launch token".into()))?;
    let (provider, upstream) = if requested.starts_with("ccs-agy-") && mode == GatewayMode::Stack {
        db.get_all_providers(&AppType::Agy)
            .map_err(|e| ProxyError::DatabaseError(e.to_string()))?
            .into_values()
            .filter(eligible)
            .find(|p| alias(&p.id) == requested)
            .and_then(|p| custom_model(&p).map(|m| (p, m)))
            .ok_or_else(|| ProxyError::InvalidRequest("Unknown Antigravity model".into()))?
    } else {
        let p = db
            .get_provider_by_id(&default, &AppType::Agy)
            .map_err(|e| ProxyError::DatabaseError(e.to_string()))?
            .filter(eligible)
            .ok_or(ProxyError::NoAvailableProvider)?;
        (p, requested.to_string())
    };
    Ok(StackTarget {
        provider,
        upstream_model: upstream,
        original_model: requested.into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn card(id: &str, model: Value) -> Provider {
        Provider::with_id(
            id.into(),
            id.into(),
            json!({"env":{"GEMINI_API_KEY":"fixture"},"config":{"model":model}}),
            None,
        )
    }

    fn grant(default: &str, mode: GatewayMode) -> String {
        let token = uuid::Uuid::new_v4().to_string();
        TOKENS
            .lock()
            .unwrap()
            .insert((default.into(), mode), token.clone());
        token
    }

    #[test]
    fn stacked_alias_survives_a_model_change_and_follows_the_current_model() {
        let db = Database::memory().unwrap();
        db.save_provider(
            &AppType::Agy,
            &card("gw-alias-a", json!({"name":"gemini-4-a","custom":true})),
        )
        .unwrap();
        let token = grant("gw-alias-a", GatewayMode::Stack);
        let requested = alias("gw-alias-a");
        assert_eq!(
            resolve(&db, &token, &requested).unwrap().upstream_model,
            "gemini-4-a"
        );
        db.save_provider(
            &AppType::Agy,
            &card("gw-alias-a", json!({"name":"gemini-4-b","custom":true})),
        )
        .unwrap();
        let target = resolve(&db, &token, &requested).unwrap();
        assert_eq!(target.provider.id, "gw-alias-a");
        assert_eq!(target.upstream_model, "gemini-4-b");
        assert_eq!(target.original_model, requested);
    }

    #[test]
    fn built_in_display_names_and_unmarked_ids_are_not_stack_targets() {
        let db = Database::memory().unwrap();
        db.save_provider(
            &AppType::Agy,
            &card(
                "gw-plain-default",
                json!({"name":"gemini-4-a","custom":true}),
            ),
        )
        .unwrap();
        db.save_provider(&AppType::Agy, &card("gw-plain-id", json!({"name":"Flash"})))
            .unwrap();
        let token = grant("gw-plain-default", GatewayMode::Stack);
        assert!(matches!(
            resolve(&db, &token, &alias("gw-plain-id")),
            Err(ProxyError::InvalidRequest(_))
        ));
        // 内置模型的请求交给默认那家，模型名原样上送。
        let target = resolve(&db, &token, "gemini-3.8-flash").unwrap();
        assert_eq!(target.provider.id, "gw-plain-default");
        assert_eq!(target.upstream_model, "gemini-3.8-flash");
    }

    #[test]
    fn route_tokens_never_reach_other_cards_through_aliases() {
        let db = Database::memory().unwrap();
        db.save_provider(
            &AppType::Agy,
            &card("gw-route-a", json!({"name":"gemini-4-a","custom":true})),
        )
        .unwrap();
        db.save_provider(
            &AppType::Agy,
            &card("gw-route-b", json!({"name":"gemini-4-b","custom":true})),
        )
        .unwrap();
        let token = grant("gw-route-a", GatewayMode::Route);
        let target = resolve(&db, &token, &alias("gw-route-b")).unwrap();
        assert_eq!(target.provider.id, "gw-route-a");
        assert!(matches!(
            resolve(&db, "not-a-launch-token", "gemini-4-a"),
            Err(ProxyError::AuthError(_))
        ));
    }
}
