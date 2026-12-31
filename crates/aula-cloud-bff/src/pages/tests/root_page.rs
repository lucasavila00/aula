//! The page `/`: the organizations of a person, with their newest projects and the videos of these.

use aula_contract::SiteVideo;

use super::strangers::Finance;
use super::*;
use crate::orgs::tests::address;

/// The name, the number of the projects and `[address, videoCount]` of each project, of each organization.
async fn sections(install: &Install, person: &str) -> Value {
    let (component, props) = install.page_of(person, "/").await;
    assert_eq!(component, "Orgs");
    let sections = props["orgs"].as_array().unwrap().iter().map(|org| {
        let projects = org["projects"].as_array().unwrap().iter();
        let projects: Vec<_> =
            projects.map(|one| json!([one["address"], one["videoCount"]])).collect();
        json!([org["name"], org["projectCount"], projects])
    });
    sections.collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn each_organization_shows_its_newest_projects_with_their_videos() {
    let finance = Finance::new().await;
    let install = &finance.install;
    let empty = install.server.create_org(&address("beta"), "Beta", &ana()).await.unwrap();
    assert!(empty);
    let other = PersonId::of("bruno".to_owned());
    install.sign_in("bruno").await;
    assert!(install.server.create_org(&address("secret"), "Secret", &other).await.unwrap());
    finance.copies("secret", "hidden", |_| None).await;
    install.sql("UPDATE members SET role = 'reader' FROM org_addresses WHERE org_addresses.org = members.org AND address = 'acme' AND person = 'bruno'").await;

    // A new project has nothing published, so it is after the others.
    let acme = install.server.acme().await;
    let new = Address::parse("a-new-one").unwrap();
    assert!(
        install.server.create_project(&acme, &new, "A new one", Actor::web(&ana())).await.unwrap()
    );
    let acme_shows = async |count: usize, projects: Value| {
        let acme = json!(["ACME", count, projects]);
        assert_eq!(sections(install, "ana").await, json!([acme, ["Beta", 0, []]]));
        // A reader sees the same, also of a private project, and nothing of Beta.
        let secret = json!(["Secret", 1, [["hidden", 2]]]);
        assert_eq!(sections(install, "bruno").await, json!([acme, secret]));
    };
    acme_shows(2, json!([["finance", 2], ["a-new-one", 0]])).await;

    // The newest version is first, and there are at most 3 projects.
    for address in ["older", "newer", "oldest"] {
        finance
            .copies("acme", address, |id| {
                Some(format!("{address}{id}").chars().cycle().take(22).collect())
            })
            .await;
    }
    install
        .sql(
            "UPDATE versions SET published_at = published_at + days * interval '1 day'
             FROM projects, (VALUES ('newer', 1), ('older', -1), ('oldest', -2)) AS new (address, days)
             WHERE projects.id = project AND projects.name = address",
        )
        .await;
    acme_shows(5, json!([["newer", 2], ["finance", 2], ["older", 2]])).await;

    // Nobody sees an archived project here, also not an admin.
    let archive = json!({ "address": "newer" });
    assert_eq!(install.act("project/archive", archive).await.0, StatusCode::SEE_OTHER);
    acme_shows(4, json!([["finance", 2], ["older", 2], ["oldest", 2]])).await;

    // A video has the link and the picture that it has on the page of its project.
    let (_, root) = install.page("/").await;
    let (_, page) = install.page("/acme/projects/finance").await;
    let of_project = |field: &str| -> Vec<Value> {
        let playlists = page["playlists"].as_array().unwrap().iter();
        let videos = playlists.flat_map(|one| one["videos"].as_array().unwrap());
        videos.map(|video| video[field].clone()).collect()
    };
    for field in ["title", "link", "still"] {
        let videos = root["orgs"][0]["projects"][0]["videos"].as_array().unwrap().iter();
        let shown: Vec<_> = videos.map(|video| video[field].clone()).collect();
        assert_eq!(shown, of_project(field), "{field}");
    }
}

/// A project of many videos gives its first ones, and the number of all.
#[tokio::test(flavor = "multi_thread")]
async fn a_project_shows_its_first_videos() {
    let finance = Finance::new().await;
    let edit = |site: &mut SiteFile| {
        let first = site.videos[0].clone();
        site.videos = (0..10)
            .map(|at| SiteVideo {
                id: format!("video-{at}"),
                link_id: format!("{at:022}"),
                ..first.clone()
            })
            .collect();
        site.playlists.truncate(1);
        site.playlists[0].videos = site.videos.iter().map(|video| video.id.clone()).collect();
    };
    finance.install.edits_site(&finance.main, edit).await;
    let (_, root) = finance.install.page("/").await;
    let project = &root["orgs"][0]["projects"][0];
    let shown = project["videos"].as_array().unwrap();
    let ids: Vec<_> =
        shown.iter().map(|video| video["localId"].as_str().unwrap().to_owned()).collect();
    assert_eq!(ids, (0..8).map(|at| format!("video-{at}")).collect::<Vec<_>>());
    assert_eq!(project["videoCount"], json!(10));
}
