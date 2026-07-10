// Shared helpers for reading a project's Client PM assignment(s).
//
// Projects can now have multiple Client PMs (Project.clientPMs, backed by the
// ProjectClientPM join table). For backward compatibility, API responses may
// still carry the legacy singular fields (clientPm: number, clientPM: {id,name,email}),
// e.g. for data that predates the migration. These helpers always prefer the
// array form and fall back to the legacy singular form only if the array is absent.

export function getClientPmList(project) {
  if (Array.isArray(project?.clientPMs) && project.clientPMs.length) {
    return project.clientPMs;
  }
  if (project?.clientPM) return [project.clientPM];
  return [];
}

export function isUserProjectClientPm(project, userId) {
  const uid = Number(userId);
  if (!Number.isFinite(uid)) return false;

  const list = getClientPmList(project);
  if (list.length) {
    return list.some((pm) => pm?.id != null && Number(pm.id) === uid);
  }

  // Legacy fallback for data/responses without clientPMs/clientPM populated
  const pm = project?.clientPm ?? project?.clientpm ?? project?.client_pm;
  return pm != null && Number(pm) === uid;
}

export function getClientPmNames(project) {
  const list = getClientPmList(project);
  if (list.length) {
    return list.map((pm) => pm?.name).filter(Boolean).join(', ');
  }
  return project?.clientPm?.name || '';
}

export function getClientPmEmails(project) {
  return getClientPmList(project)
    .map((pm) => pm?.email)
    .filter(Boolean);
}
