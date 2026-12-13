import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  Folder,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  Play,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import { formatBytes, GameEntry } from '../domain/game';
import {
  DEFAULT_GITHUB_REPO,
  downloadGitHubFileAsBrowserFile,
  fetchGitHubFilePreviewText,
  fetchGitHubRepoSnapshot,
  GitHubBranchItem,
  GitHubCommitItem,
  GitHubContentItem,
  GitHubReleaseItem,
  GitHubRepoConfig,
  GitHubRepoMeta,
  GitHubWorkflowRunItem,
  isPreviewableTextFile,
  isSupportedRomFileName,
  parseGitHubRepoInput,
} from '../data/githubRepo';

interface GitHubRepoViewProps {
  config: GitHubRepoConfig;
  games: GameEntry[];
  onChangeConfig: (next: GitHubRepoConfig) => void;
  onImportRemoteFile: (file: File) => Promise<GameEntry | null>;
  onLaunchGame: (game: GameEntry) => void;
  onExportManifest: () => void;
}

function formatIsoDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ts));
}

export function GitHubRepoView({
  config,
  games,
  onChangeConfig,
  onImportRemoteFile,
  onLaunchGame,
  onExportManifest,
}: GitHubRepoViewProps) {
  const [currentPath, setCurrentPath] = useState('');
  const [meta, setMeta] = useState<GitHubRepoMeta | null>(null);
  const [contents, setContents] = useState<GitHubContentItem[]>([]);
  const [commits, setCommits] = useState<GitHubCommitItem[]>([]);
  const [releases, setReleases] = useState<GitHubReleaseItem[]>([]);
  const [branches, setBranches] = useState<GitHubBranchItem[]>([]);
  const [workflowRuns, setWorkflowRuns] = useState<GitHubWorkflowRunItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingRepo, setEditingRepo] = useState(false);
  const [repoInput, setRepoInput] = useState(
    `https://github.com/${config.owner}/${config.repo}`,
  );
  const [branchInput, setBranchInput] = useState(config.branch);
  const [formError, setFormError] = useState<string | null>(null);

  const [busyPath, setBusyPath] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<{
    name: string;
    path: string;
    content: string;
  } | null>(null);
  const [expandPreview, setExpandPreview] = useState(false);

  const loadSnapshot = useCallback(
    async (targetConfig: GitHubRepoConfig, path: string) => {
      setLoading(true);
      setError(null);
      try {
        const snapshot = await fetchGitHubRepoSnapshot(targetConfig, path);
        setMeta(snapshot.meta);
        setContents(snapshot.contents);
        setCommits(snapshot.commits);
        setReleases(snapshot.releases);
        setBranches(snapshot.branches);
        setWorkflowRuns(snapshot.workflowRuns);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach GitHub repository.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadSnapshot(config, currentPath);
  }, [config, currentPath, loadSnapshot]);

  const handleApplyRepo = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseGitHubRepoInput(repoInput, branchInput);
    if (!parsed) {
      setFormError('Enter a valid GitHub URL or owner/repo format.');
      return;
    }
    setFormError(null);
    setCurrentPath('');
    setPreviewFile(null);
    onChangeConfig(parsed);
    setEditingRepo(false);
  };

  const handleResetDefault = () => {
    setFormError(null);
    setCurrentPath('');
    setPreviewFile(null);
    setRepoInput(
      `https://github.com/${DEFAULT_GITHUB_REPO.owner}/${DEFAULT_GITHUB_REPO.repo}`,
    );
    setBranchInput(DEFAULT_GITHUB_REPO.branch);
    onChangeConfig(DEFAULT_GITHUB_REPO);
    setEditingRepo(false);
  };

  const findLocalGame = (fileName: string): GameEntry | null =>
    games.find(
      (g) => g.fileName.trim().toLowerCase() === fileName.trim().toLowerCase(),
    ) ?? null;

  const handlePlayItem = async (item: GitHubContentItem) => {
    const existing = findLocalGame(item.name);
    if (existing) {
      onLaunchGame(existing);
      return;
    }
    setBusyPath(item.path);
    try {
      const file = await downloadGitHubFileAsBrowserFile(item);
      const imported = await onImportRemoteFile(file);
      if (imported) {
        onLaunchGame(imported);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to launch ${item.name}.`,
      );
    } finally {
      setBusyPath(null);
    }
  };

  const handlePreviewItem = async (item: GitHubContentItem) => {
    setBusyPath(item.path);
    try {
      const content = await fetchGitHubFilePreviewText(item);
      setPreviewFile({ name: item.name, path: item.path, content });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to preview ${item.name}.`,
      );
    } finally {
      setBusyPath(null);
    }
  };

  const pathSegments = currentPath.split('/').filter(Boolean);

  return (
    <div className="space-y-4">
      {/* Condensed Header */}
      <div className="retro-panel rounded-xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-200">
            {meta ? (
              <>
                <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{meta.visibility}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-amber-200">
                  {config.branch}
                </span>
                <span aria-hidden="true">·</span>
                <span>Updated {formatIsoDate(meta.pushedAt)}</span>
              </>
            ) : (
              <span>GitHub Repository Connection</span>
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            {config.owner}/{config.repo}
          </h1>
          <p className="text-xs text-slate-200 max-w-2xl">
            {meta?.description ||
              'Browse files, inspect commits and releases, and import compatible homebrew ROMs directly from your GitHub repository.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          {branches.length > 0 && (
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#090D22] border-2 border-slate-300/35 text-xs text-slate-100">
              <GitBranch className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <select
                aria-label="Select GitHub branch"
                value={config.branch}
                onChange={(e) => {
                  const nextBranch = e.target.value;
                  setCurrentPath('');
                  setPreviewFile(null);
                  setBranchInput(nextBranch);
                  onChangeConfig({ ...config, branch: nextBranch });
                }}
                className="bg-[#090D22] text-xs font-mono text-amber-200 focus:outline-none cursor-pointer"
              >
                {branches.map((b) => (
                  <option key={b.name} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => void loadSnapshot(config, currentPath)}
            disabled={loading}
            className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setRepoInput(`https://github.com/${config.owner}/${config.repo}`);
              setBranchInput(config.branch);
              setEditingRepo((v) => !v);
            }}
            className="retro-btn-cobalt inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <GitBranch className="w-3.5 h-3.5 text-amber-300" />
            Change Repo
          </button>
          <a
            href={`https://github.com/${config.owner}/${config.repo}/tree/${encodeURIComponent(config.branch)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="retro-btn-gold inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Open on GitHub
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Switch Repository Form */}
      {editingRepo && (
        <form
          onSubmit={handleApplyRepo}
          className="retro-panel rounded-xl p-4 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-8 space-y-1.5">
              <label
                htmlFor="github-repo-url"
                className="block text-xs font-medium text-slate-300"
              >
                GitHub Repository URL or owner/repo
              </label>
              <input
                id="github-repo-url"
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="https://github.com/daveanthony315/THDRRetrocade1"
                className="w-full px-3 py-2 text-sm text-white bg-[#0D1119] border border-white/[0.1] rounded-lg focus:border-cyan-400 font-mono"
              />
            </div>
            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="github-repo-branch"
                className="block text-xs font-medium text-slate-300"
              >
                Branch
              </label>
              <input
                id="github-repo-branch"
                type="text"
                value={branchInput}
                onChange={(e) => setBranchInput(e.target.value)}
                placeholder="main"
                className="w-full px-3 py-2 text-sm text-white bg-[#0D1119] border border-white/[0.1] rounded-lg focus:border-cyan-400 font-mono"
              />
            </div>
          </div>

          {formError && <p className="text-xs text-rose-300">{formError}</p>}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleResetDefault}
              className="text-xs font-medium text-slate-400 hover:text-slate-200"
            >
              Reset to daveanthony315/THDRRetrocade1
            </button>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditingRepo(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-[#090C12] bg-cyan-400 hover:bg-cyan-300 rounded-lg transition-colors whitespace-nowrap"
              >
                Connect Repository
              </button>
            </div>
          </div>
        </form>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200">
          {error}
        </div>
      )}

      {/* Main Grid: File Explorer + Commits & Releases */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Live File Browser */}
        <section className="lg:col-span-8 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5 retro-panel-deep rounded-lg px-3.5 py-2">
            <div className="flex items-center flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setCurrentPath('');
                  setPreviewFile(null);
                }}
                className="font-bold text-amber-300 hover:text-amber-200"
              >
                {config.repo}
              </button>
              {pathSegments.map((seg, idx) => {
                const subPath = pathSegments.slice(0, idx + 1).join('/');
                return (
                  <span key={subPath} className="inline-flex items-center gap-1.5">
                    <span className="text-slate-400">/</span>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentPath(subPath);
                        setPreviewFile(null);
                      }}
                      className="text-slate-100 hover:text-amber-200"
                    >
                      {seg}
                    </button>
                  </span>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onExportManifest}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Manifest JSON
            </button>
          </div>

          <div className="retro-panel rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-10 rounded-lg bg-white/[0.04] animate-pulse"
                  />
                ))}
              </div>
            ) : contents.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No files found at this repository path.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {currentPath && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = pathSegments.slice(0, -1).join('/');
                      setCurrentPath(parent);
                      setPreviewFile(null);
                    }}
                    className="w-full px-5 py-3 text-left text-sm font-mono text-slate-400 hover:bg-white/[0.03] hover:text-white transition-colors"
                  >
                    ..
                  </button>
                )}

                {contents.map((item) => {
                  const isRom =
                    item.type === 'file' && isSupportedRomFileName(item.name);
                  const canPreview =
                    item.type === 'file' && isPreviewableTextFile(item.name);
                  const busy = busyPath === item.path;

                  return (
                    <div
                      key={item.sha + item.path}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.type === 'dir' ? (
                          <Folder className="w-4 h-4 text-cyan-400 shrink-0" />
                        ) : (
                          <FileCode2 className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        {item.type === 'dir' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCurrentPath(item.path);
                              setPreviewFile(null);
                            }}
                            className="text-sm font-medium text-white hover:text-cyan-300 truncate text-left"
                          >
                            {item.name}
                          </button>
                        ) : (
                          <span className="text-sm text-slate-200 truncate">
                            {item.name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {item.type === 'file' && (
                          <span className="text-xs font-mono text-slate-500 tabular-nums hidden sm:inline">
                            {formatBytes(item.size)}
                          </span>
                        )}

                        {isRom && (() => {
                          const isOffline = Boolean(findLocalGame(item.name));
                          return (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePlayItem(item)}
                              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                                isOffline
                                  ? 'retro-btn-gold'
                                  : 'retro-btn-cobalt text-sky-200'
                              }`}
                            >
                              {isOffline ? (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                <Globe className="w-3.5 h-3.5 text-sky-300" />
                              )}
                              {busy
                                ? 'Connecting...'
                                : isOffline
                                  ? 'Play'
                                  : 'Play Online'}
                            </button>
                          );
                        })()}

                        {canPreview && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handlePreviewItem(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#171E2C] border border-white/[0.08] hover:bg-[#202A3C] rounded-md transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {busy ? 'Loading...' : 'Preview'}
                          </button>
                        )}

                        <a
                          href={item.htmlUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.name} on GitHub`}
                          className="p-1.5 text-slate-400 hover:text-white transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* File Preview Box — Clickable Expandable Without Scrollbars */}
          {previewFile && (() => {
            const lines = previewFile.content.split('\n');
            const isLong = lines.length > 24;
            const visibleContent =
              expandPreview || !isLong
                ? previewFile.content
                : lines.slice(0, 24).join('\n');
            return (
              <div className="retro-panel rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 border-b border-white/[0.1] bg-[#080C1F]/65 flex items-center justify-between gap-3">
                  <span className="text-xs font-mono text-amber-200 truncate">
                    {previewFile.path}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {isLong && (
                      <button
                        type="button"
                        onClick={() => setExpandPreview((v) => !v)}
                        className="retro-btn-cobalt px-2.5 py-1 text-xs font-semibold text-amber-200 rounded whitespace-nowrap"
                      >
                        {expandPreview
                          ? 'Collapse'
                          : `Expand Full (${lines.length} lines)`}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewFile(null);
                        setExpandPreview(false);
                      }}
                      aria-label="Close file preview"
                      className="p-1 text-slate-300 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <pre className="p-4 text-xs font-mono text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                  {visibleContent}
                </pre>
              </div>
            );
          })()}

          {/* Sync Guidance */}
          <div className="p-4 rounded-xl retro-panel space-y-1.5">
            <h2 className="text-xs font-bold text-amber-300">
              Syncing Homebrew Files &amp; App Code
            </h2>
            <p className="text-xs text-slate-200 leading-relaxed">
              Supported homebrew ROMs pushed to{' '}
              <span className="font-mono text-amber-200">
                {config.owner}/{config.repo}
              </span>{' '}
              appear above with one-tap <span className="text-white font-semibold">Play Online</span>. Use the GitHub sync button in the AI Studio toolbar to push this workspace&apos;s code.
            </p>
          </div>
        </section>

        {/* Right: Recent Commits & Releases */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="retro-panel rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.1] bg-[#080C1F]/65 flex items-center justify-between">
              <h2 className="text-xs font-bold text-amber-300">
                Recent Commits
              </h2>
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                {commits.length}
              </span>
            </div>

            {loading ? (
              <div className="p-4 space-y-2.5">
                <div className="h-9 rounded-lg bg-white/[0.06] animate-pulse" />
                <div className="h-9 rounded-lg bg-white/[0.06] animate-pulse" />
              </div>
            ) : commits.length === 0 ? (
              <div className="p-4 text-xs text-slate-300">
                No commits found on branch {config.branch}.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {commits.map((c) => (
                  <a
                    key={c.sha}
                    href={c.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block px-4 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-start gap-2">
                      <GitCommitHorizontal className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-white truncate">
                          {c.message}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-300 flex items-center gap-1.5 tabular-nums">
                          <span className="font-mono text-amber-200">
                            {c.shortSha}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{c.authorName}</span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">
                            {formatIsoDate(c.date)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="retro-panel rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.1] bg-[#080C1F]/65 flex items-center justify-between">
              <h2 className="text-xs font-bold text-amber-300">
                CI &amp; APK Builds
              </h2>
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                {workflowRuns.length}
              </span>
            </div>

            {loading ? (
              <div className="p-4">
                <div className="h-10 rounded-lg bg-white/[0.06] animate-pulse" />
              </div>
            ) : workflowRuns.length === 0 ? (
              <div className="p-4 text-xs text-slate-300 leading-relaxed">
                No GitHub Actions runs yet for {config.owner}/{config.repo}.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.08]">
                {workflowRuns.map((run) => {
                  const outcome = run.conclusion || run.status;
                  const statusTone =
                    outcome === 'success'
                      ? 'text-emerald-300'
                      : outcome === 'failure'
                        ? 'text-rose-300'
                        : 'text-amber-300';
                  return (
                    <a
                      key={run.id}
                      href={run.htmlUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block px-4 py-3 hover:bg-white/[0.04] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {run.name}
                        </span>
                        <span
                          className={`text-[11px] font-mono uppercase font-bold ${statusTone}`}
                        >
                          {outcome}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-300 flex items-center gap-1.5 tabular-nums">
                        <span className="font-mono text-amber-200 truncate">
                          {run.branch}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="whitespace-nowrap">
                          {formatIsoDate(run.createdAt)}
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </div>

          <div className="retro-panel rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 border-b border-white/[0.1] bg-[#080C1F]/65 flex items-center justify-between">
              <h2 className="text-xs font-bold text-amber-300">Releases</h2>
              <span className="text-xs font-mono text-slate-300 tabular-nums">
                {releases.length}
              </span>
            </div>

            {loading ? (
              <div className="p-5">
                <div className="h-10 rounded-lg bg-white/[0.04] animate-pulse" />
              </div>
            ) : releases.length === 0 ? (
              <div className="p-5 text-xs text-slate-400 leading-relaxed">
                No GitHub releases published yet for {config.owner}/{config.repo}.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06]">
                {releases.map((rel) => (
                  <a
                    key={rel.id}
                    href={rel.htmlUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block px-5 py-3.5 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-white truncate">
                        <Tag className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        {rel.name}
                      </span>
                      <span className="text-xs font-mono text-slate-400 whitespace-nowrap">
                        {rel.tagName}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-400 tabular-nums">
                      {formatIsoDate(rel.publishedAt)} · {rel.assetsCount} asset
                      {rel.assetsCount === 1 ? '' : 's'}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
