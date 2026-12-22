/** The build this tab is running. Numbers come from CI (the workflow run number); local builds report "dev". */
export function buildInfo(): { number: string; sha: string; label: string } {
  const number = typeof __BUILD_NUMBER__ === 'undefined' ? 'dev' : __BUILD_NUMBER__;
  const sha = typeof __BUILD_SHA__ === 'undefined' ? '' : __BUILD_SHA__;
  return { number, sha, label: number === 'dev' ? 'dev build' : `build ${number}${sha ? ` · ${sha}` : ''}` };
}
