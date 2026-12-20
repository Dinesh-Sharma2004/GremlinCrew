export async function confirmedAnalysis(api, project, repo, pr) {
  if (pr?.state !== 'open' || pr.draft !== false) return null;

  return observedAnalysis(api, project, repo, pr);
}

export async function observedAnalysis(api, project, repo, pr) {
  if (pr?.state !== 'open') return null;
  const number = pr.number;
  if (!Number.isSafeInteger(number) || number <= 0) return null;

  const head = pr.head;
  const base = pr.base;
  if (
    !/^[0-9a-f]{40}$/i.test(head?.sha ?? '') ||
    head?.repo?.full_name !== repo ||
    base?.repo?.full_name !== repo ||
    !head?.ref ||
    !base?.ref
  )
    return null;

  const url = `https://github.com/${repo}/pull/${number}`;
  if (pr.html_url !== url) return null;

  function matchingRecord(response) {
    const records = response?.pullRequests;
    if (!Array.isArray(records) || records.filter((r) => r?.key === String(number)).length !== 1) return null;
    const matches = records.filter(
      (record) =>
        record?.key === String(number) &&
        record?.url === url &&
        record?.commit?.sha === head.sha &&
        record?.base === base.ref &&
        record?.branch === head.ref &&
        (record?.status?.qualityGateStatus === 'OK' || record?.status?.qualityGateStatus === 'ERROR'),
    );
    return matches.length === 1 ? matches[0] : null;
  }

  const first = matchingRecord(await api('project_pull_requests/list', { project }));
  if (!first?.analysisDate) return null;

  const gate = (
    await api('qualitygates/project_status', {
      projectKey: project,
      pullRequest: number,
    })
  )?.projectStatus?.status;

  if (gate !== first.status.qualityGateStatus) return null;

  const second = matchingRecord(await api('project_pull_requests/list', { project }));
  if (
    !second ||
    second.commit.sha !== first.commit.sha ||
    second.analysisDate !== first.analysisDate ||
    second.status.qualityGateStatus !== gate
  )
    return null;

  return gate;
}
