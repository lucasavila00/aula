//! The page `/`. With one space it goes there. With more, it shows the spaces where the browser can have a sign-in, and names
//! no other one.

use aula_cloud_contract::{SpaceLink, SpacesProps};
use aula_inertia::{Reply, Request, redirect};

use super::WebApp;
use super::view::{home, page_head};
use crate::spaces::SpaceManager as _;

pub async fn spaces(
    app: WebApp,
    (): (),
    request: Request,
    (): (),
    (): (),
) -> Result<SpacesProps, Reply> {
    let server = &app.server;
    let all = server.spaces.spaces().await?;
    if let [only] = &all[..] {
        return Err(redirect(home(&only.address)));
    }
    let mut spaces = Vec::new();
    for space in all {
        if server.authentication.has_session(&space.provider, &request.headers).await? {
            spaces.push(SpaceLink { href: home(&space.address), name: space.name });
        }
    }
    Ok(SpacesProps { head: page_head(&[]), spaces })
}
