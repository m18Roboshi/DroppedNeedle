//! OpenSubsonic `playlistFolders` (version 1): each person's own folders
//! for playlists, over the same rows as the web UI's.
//!
//! Written against the extension's draft (opensubsonic.github.io pull
//! request 286, read 2026-11-30). Folder ids go out as they are stored;
//! playlist ids carry their usual prefix. A folder or playlist the caller
//! may not use is 70, a move into itself 0, nothing to change and missing
//! or unpaired parameters 10. `username` on getPlaylistFolders is ignored:
//! the answer is always the caller's own, as getUser does.

use droppedneedle_catalog::collections::store::folders::FolderChange;

use super::error::{PARAM_MISSING, SubsonicError};
use super::ids::{IdKind, decode_expect, encode};
use super::models::{SPlaylistFolder, SPlaylistFolders, SPlaylistPlacement};
use super::{Ctx, Outcome};

/// A required parameter, or 10.
fn required(ctx: &Ctx<'_>, key: &str) -> Result<String, SubsonicError> {
    ctx.p(key)?
        .filter(|value| !value.is_empty())
        .ok_or_else(|| {
            SubsonicError::new(
                PARAM_MISSING,
                format!("Required parameter '{key}' is missing"),
            )
        })
}

/// The folder a parameter names: empty or absent is the top.
fn folder_param(ctx: &Ctx<'_>, key: &str) -> Result<Option<String>, SubsonicError> {
    Ok(ctx.p(key)?.filter(|value| !value.is_empty()))
}

/// The playlists `playlistId` names, unprefixed; at least one.
fn playlist_params(ctx: &Ctx<'_>) -> Result<Vec<String>, SubsonicError> {
    let ids = ctx.plist("playlistId")?;
    if ids.is_empty() {
        return Err(SubsonicError::new(
            PARAM_MISSING,
            "Required parameter 'playlistId' is missing",
        ));
    }
    ids.iter()
        .map(|id| decode_expect(id, IdKind::Playlist))
        .collect()
}

/// The caller's folders and placements.
async fn organization(ctx: &Ctx<'_>) -> Result<SPlaylistFolders, SubsonicError> {
    let user_id = ctx.user()?.user_id().to_owned();
    let kept = ctx
        .store
        .playlist_folders(&user_id)
        .await
        .map_err(Ctx::store_err)?;
    Ok(SPlaylistFolders {
        playlistFolder: kept
            .folders
            .into_iter()
            .map(|folder| SPlaylistFolder {
                id: folder.id,
                name: folder.name,
                parentId: folder.parent_id,
                sortOrder: folder.sort_order,
            })
            .collect(),
        playlistPlacement: kept
            .placements
            .into_iter()
            .map(|placement| SPlaylistPlacement {
                playlistId: encode(IdKind::Playlist, &placement.playlist_id),
                playlistFolderId: placement.folder_id,
                sortOrder: placement.sort_order,
            })
            .collect(),
    })
}

/// getPlaylistFolders: every folder, flat, and every placement.
pub async fn playlist_folders(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    Outcome::keyed("playlistFolders", organization(ctx).await?)
}

/// createPlaylistFolder: the new folder.
pub async fn create_playlist_folder(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    let name = required(ctx, "name")?;
    let parent = folder_param(ctx, "parentId")?;
    let sort_order = ctx.pint("sortOrder", None, None, None)?;
    let user_id = ctx.user()?.user_id().to_owned();
    let id = ctx
        .store
        .create_playlist_folder(&user_id, &name, parent, sort_order)
        .await
        .map_err(Ctx::store_err)?;
    let folder = organization(ctx)
        .await?
        .playlistFolder
        .into_iter()
        .find(|folder| folder.id == id)
        .ok_or_else(|| SubsonicError::new(super::error::NOT_FOUND, "Playlist folder not found"))?;
    Outcome::keyed("playlistFolder", folder)
}

/// updatePlaylistFolder: rename, move (an empty `parentId` is the top) or
/// reorder; at least one.
pub async fn update_playlist_folder(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    let folder_id = required(ctx, "playlistFolderId")?;
    let change = FolderChange {
        name: ctx.p("name")?,
        parent: ctx
            .p("parentId")?
            .map(|parent| Some(parent).filter(|parent| !parent.is_empty())),
        sort_order: ctx.pint("sortOrder", None, None, None)?,
    };
    let user_id = ctx.user()?.user_id().to_owned();
    ctx.store
        .update_playlist_folder(&user_id, &folder_id, change)
        .await
        .map_err(Ctx::store_err)?;
    Ok(Outcome::ok())
}

/// deletePlaylistFolder: its folders move up a level.
pub async fn delete_playlist_folder(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    let folder_id = required(ctx, "playlistFolderId")?;
    let user_id = ctx.user()?.user_id().to_owned();
    ctx.store
        .delete_playlist_folder(&user_id, &folder_id)
        .await
        .map_err(Ctx::store_err)?;
    Ok(Outcome::ok())
}

/// addPlaylistToFolder: each `playlistId`, paired in order with a
/// `sortOrder` when they are given, placed in the folder.
pub async fn add_playlist_to_folder(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    let playlists = playlist_params(ctx)?;
    let orders = ctx.plist("sortOrder")?;
    if !orders.is_empty() && orders.len() != playlists.len() {
        return Err(SubsonicError::new(
            PARAM_MISSING,
            "Give one sortOrder for each playlistId, or none",
        ));
    }
    let orders: Vec<Option<i64>> = if orders.is_empty() {
        vec![None; playlists.len()]
    } else {
        orders
            .iter()
            .map(|order| {
                order.trim().parse().map(Some).map_err(|_| {
                    SubsonicError::new(PARAM_MISSING, "sortOrder must be a whole number")
                })
            })
            .collect::<Result<_, _>>()?
    };
    let folder = folder_param(ctx, "playlistFolderId")?;
    let user_id = ctx.user()?.user_id().to_owned();
    ctx.store
        .place_playlists(
            &user_id,
            playlists.into_iter().zip(orders).collect(),
            folder,
        )
        .await
        .map_err(Ctx::store_err)?;
    Ok(Outcome::ok())
}

/// removePlaylistFromFolder: one not there is not an error.
pub async fn remove_playlist_from_folder(ctx: &Ctx<'_>) -> Result<Outcome, SubsonicError> {
    let playlists = playlist_params(ctx)?;
    let folder = folder_param(ctx, "playlistFolderId")?;
    let user_id = ctx.user()?.user_id().to_owned();
    ctx.store
        .unplace_playlists(&user_id, playlists, folder)
        .await
        .map_err(Ctx::store_err)?;
    Ok(Outcome::ok())
}
