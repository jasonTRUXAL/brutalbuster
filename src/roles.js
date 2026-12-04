// Who may do what in admin mode, on the Worker and in the browser alike (pure).
//   owner  the ADMINS var (Twitch ids; * for everyone, as on staging): everything
//   admin  added in admin mode's Staff tab (by an owner): everything but adding or
//          removing other admins
//   mod    added by an owner or admin: makes prize sets, games, boards and the radio as a
//          draft (on brutalbuster.com an owner or admin approves it); nothing that touches
//          other players, their roles, or their own tokens and prizes
export const ROLES = ['owner', 'admin', 'mod'];
export const ROLE_NAMES = { owner: 'Owner', admin: 'Admin', mod: 'Mod' };

const RANK = { owner: 3, admin: 2, mod: 1 };

/**
 * True if `role` may do `what`:
 *   content  edit the store's content (on brutalbuster.com, the draft), upload files
 *   approve  put the draft live, or throw it away; publish from staging
 *   files    delete an uploaded file (none of the content may use it). Not mods: it
 *            can't wait in a draft, and both stores share the files
 *   testing  the Testing tab's tokens, prizes and card (on their own account)
 *   staff    see and change the staff list (canManage() says whom)
 */
export function can(role, what) {
  const r = RANK[role] || 0;
  if (what === 'content') return r >= 1;
  if (what === 'approve' || what === 'files' || what === 'testing' || what === 'staff') return r >= 2;
  return false;
}

/** True if `role` may give someone `target` (or take it away): owners any, admins mods. */
export const canManage = (role, target) => target in RANK && target !== 'owner' && (role === 'owner' || (role === 'admin' && target === 'mod'));

/** The role a Twitch user id has: the ADMINS list (`admins`, the var), else `stored` (the roles table's), else null. */
export function roleFrom(admins, id, stored) {
  const list = String(admins || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (list.includes('*') || list.includes(String(id))) return 'owner';
  return stored === 'admin' || stored === 'mod' ? stored : null;
}
