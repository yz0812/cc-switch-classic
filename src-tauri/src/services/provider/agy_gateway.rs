//! Per-terminal Antigravity routes share the local Gemini forwarder. A launch token
//! selects the default provider and mode without exposing upstream credentials.
use super::agy_direct;
use crate::{
    agy_config, database::Database, mode::stack::StackTarget, provider::Provider,
    proxy::ProxyError, store::AppState,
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
fn model(p: &Provider) -> Option<&str> {
    p.settings_config
        .pointer("/config/model/name")
        .and_then(Value::as_str)
        .or_else(|| {
            p.settings_config
                .pointer("/env/GEMINI_MODEL")
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|s| !s.is_empty())
}
fn alias(id: &str, model: &str) -> String {
    let mut hash = Sha256::new();
    hash.update(id.as_bytes());
    hash.update([0]);
    hash.update(model.as_bytes());
    format!("ccs-agy-{:x}", hash.finalize())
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
    let mut selected = model(default).map(str::to_string);
    if mode == GatewayMode::Stack {
        for p in state
            .db
            .get_all_providers("agy")
            .map_err(|e| e.to_string())?
            .into_values()
            .filter(eligible)
        {
            if let Some(id) = model(&p).filter(|m| agy_config::is_model_id(m)) {
                let key = alias(&p.id, id);
                let label = format!("{} / {id} [{}]", p.name, &key[8..16]);
                if p.id == default.id {
                    selected = Some(key.clone());
                }
                catalog.insert(key.clone(), agy_config::catalog_entry(&key, &label));
            }
        }
    } else if let Some(id) = model(default).filter(|m| agy_config::is_model_id(m)) {
        catalog.insert(id.into(), agy_config::catalog_entry(id, id));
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
        db.get_all_providers("agy")
            .map_err(|e| ProxyError::DatabaseError(e.to_string()))?
            .into_values()
            .filter(eligible)
            .find_map(|p| {
                let m = model(&p)?.to_string();
                (alias(&p.id, &m) == requested).then_some((p, m))
            })
            .ok_or_else(|| ProxyError::InvalidRequest("Unknown Antigravity model".into()))?
    } else {
        let p = db
            .get_provider_by_id(&default, "agy")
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
