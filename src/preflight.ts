// Start-up checks that must run before @relate/relate loads, so an unsupported
// machine gets one plain sentence instead of a native-library stack trace.
// Import this module FIRST in every entry point: ES modules evaluate in import
// order, so it finishes before the Relate import that follows it.

/** "2.36" < "2.39" */
export function olderThan(version: string, floor: string): boolean {
  const a = version.split(".").map(Number);
  const b = floor.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0;
  }
  return false;
}

export function preflightProblem(env: { node: string; platform: string; arch: string; glibc?: string }): string | null {
  const major = Number(env.node.split(".")[0]);
  if (major < 22) {
    return `before-send needs Node.js 22 or newer; this is ${env.node}. Install it from https://nodejs.org`;
  }
  // The pinned @relate/relate 1.5.0 Linux library is built against glibc 2.39.
  if (env.platform === "linux" && env.glibc && olderThan(env.glibc, "2.39")) {
    return (
      `before-send cannot start on this Linux: the Relate 1.5.0 library it uses needs glibc 2.39 or newer ` +
      `(Ubuntu 24.04 or newer, Debian 13 or newer), and this system has glibc ${env.glibc}. ` +
      `Use a newer Linux, macOS or Windows.`
    );
  }
  return null;
}

const header = (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header;
const problem = preflightProblem({
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  ...(header?.glibcVersionRuntime ? { glibc: header.glibcVersionRuntime } : {}),
});
if (problem) {
  console.error(problem);
  process.exit(1);
}
