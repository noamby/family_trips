export function renderCloudShellScript(template, region) {
  if (!['europe-west1','nam5'].includes(region)) throw new Error('בחרו אזור למסד הנתונים.');
  const token='__REGION__';
  if (typeof template!=='string' || template.split(token).length!==2 || !template.startsWith('(\n  set -euo pipefail')) throw new Error('לא ניתן לטעון את הסקריפט.');
  return template.replace(token,region);
}
