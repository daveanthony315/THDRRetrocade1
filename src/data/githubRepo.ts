import {
  ALL_SUPPORTED_EXTENSIONS,
  deriveGameTitle,
  GameEntry,
  getFileExtension,
  resolveSystemFromPath,
  SystemId,
} from '../domain/game';
import { buildOnlineGameEntry } from './emudeckHomebrew';

export interface GitHubRepoConfig {
  owner: string;
  repo: string;
  branch: string;
}

export interface GitHubRomCatalogItem {
  id: string;
  title: string;
  fileName: string;
  path: string;
  sizeBytes: number;
  systemId: SystemId;
  artworkPath: string | null;
}

export interface GitHubRepoMeta {
  fullName: string;
  htmlUrl: string;
  description: string | null;
  defaultBranch: string;
  visibility: string;
  stargazersCount: number;
  forksCount: number;
  updatedAt: string;
  pushedAt: string;
}

export interface GitHubContentItem {
  name: string;
  path: string;
  sha: string;
  size: number;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  htmlUrl: string;
  downloadUrl: string | null;
}

export interface GitHubCommitItem {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  date: string;
  htmlUrl: string;
}

export interface GitHubReleaseItem {
  id: number;
  tagName: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  assetsCount: number;
}

export interface GitHubBranchItem {
  name: string;
  sha: string;
  protected: boolean;
}

export interface GitHubWorkflowRunItem {
  id: number;
  name: string;
  branch: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  htmlUrl: string;
}

export const DEFAULT_GITHUB_REPO: GitHubRepoConfig = {
  owner: 'daveanthony315',
  repo: 'THDRRetrocade1',
  branch: 'main',
};

const STORAGE_KEY = 'classic_arcade_github_repo_v1';
const SESSION_TOKEN_KEY = 'classic_arcade_github_token_session';

export function loadGitHubSessionToken(): string {
  try {
    return sessionStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function saveGitHubSessionToken(token: string): void {
  try {
    const clean = token.trim();
    if (!clean) {
      sessionStorage.removeItem(SESSION_TOKEN_KEY);
    } else {
      sessionStorage.setItem(SESSION_TOKEN_KEY, clean);
    }
  } catch {
    // Ignore storage errors
  }
}

export function loadGitHubRepoConfig(): GitHubRepoConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_GITHUB_REPO;
    const parsed = JSON.parse(raw) as Partial<GitHubRepoConfig>;
    if (parsed.owner && parsed.repo) {
      const owner = parsed.owner.trim();
      const repo = parsed.repo.trim();
      // Auto-migrate legacy empty placeholder repo to active THDRRetrocade1
      if (
        owner.toLowerCase() === 'daveanthony315' &&
        repo.toLowerCase() === 'thdrretrocade'
      ) {
        return DEFAULT_GITHUB_REPO;
      }
      return {
        owner,
        repo,
        branch: (parsed.branch || 'main').trim(),
      };
    }
    return DEFAULT_GITHUB_REPO;
  } catch {
    return DEFAULT_GITHUB_REPO;
  }
}

export function saveGitHubRepoConfig(config: GitHubRepoConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors
  }
}

export function parseGitHubRepoInput(
  input: string,
  branch = 'main',
): GitHubRepoConfig | null {
  const trimmed = input.trim().replace(/\.git$/, '').replace(/\/+$/, '');
  if (!trimmed) return null;

  // Match https://github.com/owner/repo or github.com/owner/repo
  const urlMatch = trimmed.match(
    /^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i,
  );
  if (urlMatch) {
    return {
      owner: urlMatch[1],
      repo: urlMatch[2],
      branch: branch.trim() || 'main',
    };
  }

  // Match owner/repo shorthand
  const shortMatch = trimmed.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (shortMatch) {
    return {
      owner: shortMatch[1],
      repo: shortMatch[2],
      branch: branch.trim() || 'main',
    };
  }

  return null;
}

export function isSupportedRomFileName(fileName: string): boolean {
  const ext = getFileExtension(fileName);
  return ALL_SUPPORTED_EXTENSIONS.includes(ext);
}

export function isPreviewableTextFile(fileName: string): boolean {
  const ext = getFileExtension(fileName);
  return [
    '.md',
    '.txt',
    '.json',
    '.kt',
    '.kts',
    '.ts',
    '.tsx',
    '.js',
    '.xml',
    '.gradle',
    '.properties',
    '.yml',
    '.yaml',
    '.cue',
  ].includes(ext);
}

function buildGitHubHeaders(
  token?: string,
  accept = 'application/vnd.github+json',
): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept };
  const clean = token?.trim();
  if (clean) {
    headers.Authorization = `Bearer ${clean}`;
  }
  return headers;
}

async function githubFetchJson<T>(url: string, token?: string): Promise<T> {
  const res = await fetch(url, {
    headers: buildGitHubHeaders(token),
  });

  if (res.status === 401) {
    throw new Error('GitHub token was rejected (401). Check your token permissions.');
  }
  if (res.status === 404) {
    throw new Error(
      'Repository or path not found. If this repo is private, add a GitHub Personal Access Token via Change Repo.',
    );
  }
  if (res.status === 403) {
    throw new Error(
      'GitHub API rate limit reached or access denied. Adding a GitHub token increases the rate limit.',
    );
  }
  if (!res.ok) {
    throw new Error(`GitHub API request failed (${res.status}).`);
  }
  return (await res.json()) as T;
}

export async function fetchGitHubRepoSnapshot(
  config: GitHubRepoConfig,
  path = '',
  token?: string,
): Promise<{
  meta: GitHubRepoMeta;
  contents: GitHubContentItem[];
  commits: GitHubCommitItem[];
  releases: GitHubReleaseItem[];
  branches: GitHubBranchItem[];
  workflowRuns: GitHubWorkflowRunItem[];
}> {
  const base = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;

  const rawMeta = await githubFetchJson<{
    full_name: string;
    html_url: string;
    description: string | null;
    default_branch: string;
    visibility?: string;
    private?: boolean;
    stargazers_count: number;
    forks_count: number;
    updated_at: string;
    pushed_at: string;
  }>(base, token);

  const effectiveBranch = config.branch || rawMeta.default_branch || 'main';
  const encodedPath = path
    ? '/' +
      path
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/')
    : '';

  const [rawContents, rawCommits, rawReleases, rawBranches, rawWorkflowRuns] =
    await Promise.all([
      githubFetchJson<
        Array<{
          name: string;
          path: string;
          sha: string;
          size: number;
          type: 'file' | 'dir' | 'symlink' | 'submodule';
          html_url: string;
          download_url: string | null;
        }>
      >(
        `${base}/contents${encodedPath}?ref=${encodeURIComponent(effectiveBranch)}`,
        token,
      ).catch(() => []),
      githubFetchJson<
        Array<{
          sha: string;
          html_url: string;
          commit: {
            message: string;
            author: { name: string; date: string };
          };
        }>
      >(
        `${base}/commits?sha=${encodeURIComponent(effectiveBranch)}&per_page=8`,
        token,
      ).catch(() => []),
      githubFetchJson<
        Array<{
          id: number;
          tag_name: string;
          name: string | null;
          published_at: string;
          html_url: string;
          assets: unknown[];
        }>
      >(`${base}/releases?per_page=5`, token).catch(() => []),
      githubFetchJson<
        Array<{
          name: string;
          protected: boolean;
          commit: { sha: string };
        }>
      >(`${base}/branches?per_page=20`, token).catch(() => []),
      githubFetchJson<{
        workflow_runs?: Array<{
          id: number;
          name: string | null;
          head_branch: string | null;
          status: string | null;
          conclusion: string | null;
          created_at: string;
          html_url: string;
        }>;
      }>(`${base}/actions/runs?per_page=5`, token).catch(() => ({
        workflow_runs: [],
      })),
    ]);

  const meta: GitHubRepoMeta = {
    fullName: rawMeta.full_name,
    htmlUrl: rawMeta.html_url,
    description: rawMeta.description,
    defaultBranch: rawMeta.default_branch,
    visibility: rawMeta.visibility || (rawMeta.private ? 'private' : 'public'),
    stargazersCount: rawMeta.stargazers_count,
    forksCount: rawMeta.forks_count,
    updatedAt: rawMeta.updated_at,
    pushedAt: rawMeta.pushed_at,
  };

  const contents: GitHubContentItem[] = Array.isArray(rawContents)
    ? rawContents
        .map((item) => ({
          name: item.name,
          path: item.path,
          sha: item.sha,
          size: item.size,
          type: item.type,
          htmlUrl: item.html_url,
          downloadUrl: item.download_url,
        }))
        .sort((a, b) => {
          if (a.type === 'dir' && b.type !== 'dir') return -1;
          if (a.type !== 'dir' && b.type === 'dir') return 1;
          return a.name.localeCompare(b.name);
        })
    : [];

  const commits: GitHubCommitItem[] = Array.isArray(rawCommits)
    ? rawCommits.map((c) => ({
        sha: c.sha,
        shortSha: c.sha.slice(0, 7),
        message: c.commit.message.split('\n')[0],
        authorName: c.commit.author.name,
        date: c.commit.author.date,
        htmlUrl: c.html_url,
      }))
    : [];

  const releases: GitHubReleaseItem[] = Array.isArray(rawReleases)
    ? rawReleases.map((r) => ({
        id: r.id,
        tagName: r.tag_name,
        name: r.name || r.tag_name,
        publishedAt: r.published_at,
        htmlUrl: r.html_url,
        assetsCount: Array.isArray(r.assets) ? r.assets.length : 0,
      }))
    : [];

  const branches: GitHubBranchItem[] = Array.isArray(rawBranches)
    ? rawBranches.map((b) => ({
        name: b.name,
        sha: b.commit.sha,
        protected: Boolean(b.protected),
      }))
    : [];

  const workflowRuns: GitHubWorkflowRunItem[] = Array.isArray(
    rawWorkflowRuns?.workflow_runs,
  )
    ? rawWorkflowRuns.workflow_runs.map((run) => ({
        id: run.id,
        name: run.name || 'Workflow Run',
        branch: run.head_branch || effectiveBranch,
        status: run.status || 'unknown',
        conclusion: run.conclusion,
        createdAt: run.created_at,
        htmlUrl: run.html_url,
      }))
    : [];

  return { meta, contents, commits, releases, branches, workflowRuns };
}

const EXTENSION_TO_SYSTEM_DIRECT: Record<string, SystemId> = {
  '.nes': SystemId.NES,
  '.unf': SystemId.NES,
  '.fds': SystemId.NES,
  '.sfc': SystemId.SNES,
  '.smc': SystemId.SNES,
  '.fig': SystemId.SNES,
  '.swc': SystemId.SNES,
  '.gb': SystemId.GB,
  '.gbc': SystemId.GBC,
  '.gba': SystemId.GBA,
  '.md': SystemId.GENESIS,
  '.gen': SystemId.GENESIS,
  '.smd': SystemId.GENESIS,
  '.sms': SystemId.GENESIS,
  '.gg': SystemId.GAMEGEAR,
  '.a26': SystemId.ATARI2600,
  '.2600': SystemId.ATARI2600,
  '.a52': SystemId.ATARI5200,
  '.5200': SystemId.ATARI5200,
  '.car': SystemId.ATARI5200,
  '.a78': SystemId.ATARI7800,
  '.7800': SystemId.ATARI7800,
  '.lnx': SystemId.ATARILYNX,
  '.lyx': SystemId.ATARILYNX,
  '.o': SystemId.ATARILYNX,
  '.dsk': SystemId.AMSTRADCPC,
  '.cdt': SystemId.AMSTRADCPC,
  '.sna': SystemId.AMSTRADCPC,
  '.cpr': SystemId.AMSTRADCPC,
  '.ngc': SystemId.NGPC,
  '.ngp': SystemId.NGPC,
  '.npc': SystemId.NGPC,
  '.pce': SystemId.PCENGINE,
  '.sgx': SystemId.PCENGINE,
  '.pbp': SystemId.PLAYSTATION,
  '.cue': SystemId.PLAYSTATION,
  '.iso': SystemId.PLAYSTATION,
  '.chd': SystemId.PLAYSTATION,
};

const IGNORED_REPO_PREFIXES = [
  'node_modules/',
  '.git/',
  '.github/',
  'dist/',
  'android/',
  'src/',
  'public/',
  'cores-vault/',
];

function normalizeStemKey(raw: string): string {
  return raw
    .replace(/\.[^.]+$/i, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export function getGitHubRawFileUrl(
  config: GitHubRepoConfig,
  repoPath: string,
): string {
  const encoded = repoPath
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  return `https://raw.githubusercontent.com/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/${encodeURIComponent(config.branch || 'main')}/${encoded}`;
}

export async function fetchGitHubRepoRomCatalog(
  config: GitHubRepoConfig,
  token?: string,
): Promise<GitHubRomCatalogItem[]> {
  const base = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  const branch = encodeURIComponent(config.branch || 'main');
  const data = await githubFetchJson<{
    tree?: Array<{ path: string; type: string; size?: number }>;
  }>(`${base}/git/trees/${branch}?recursive=1`, token);

  const blobs = Array.isArray(data.tree)
    ? data.tree.filter((node) => node.type === 'blob')
    : [];

  const artworkByStem = new Map<string, string>();
  for (const node of blobs) {
    const lower = node.path.toLowerCase();
    if (
      IGNORED_REPO_PREFIXES.some((p) => lower.startsWith(p)) ||
      !/\.(png|jpg|jpeg|webp)$/i.test(lower)
    ) {
      continue;
    }
    const baseName = node.path.split('/').pop() || '';
    const stem = normalizeStemKey(baseName);
    if (stem && !artworkByStem.has(stem)) {
      artworkByStem.set(stem, node.path);
    }
  }

  const roms: GitHubRomCatalogItem[] = [];
  const seen = new Set<string>();

  for (const node of blobs) {
    const lower = node.path.toLowerCase();
    if (IGNORED_REPO_PREFIXES.some((p) => lower.startsWith(p))) continue;

    const fileName = node.path.split('/').pop() || '';
    if (!isSupportedRomFileName(fileName)) continue;

    const ext = getFileExtension(fileName);
    const folderSystem = resolveSystemFromPath(node.path);
    const extSystem = EXTENSION_TO_SYSTEM_DIRECT[ext];
    // For generic .zip/.7z/.bin archives, require a console/arcade folder path
    const systemId =
      folderSystem ??
      (ext !== '.zip' && ext !== '.7z' && ext !== '.bin' ? extSystem : undefined);
    if (!systemId) continue;

    const stem = normalizeStemKey(fileName);
    const dedupKey = `${systemId}::${stem || lower}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    roms.push({
      id: `${config.owner}/${config.repo}@${node.path}`,
      title: deriveGameTitle(fileName),
      fileName,
      path: node.path,
      sizeBytes: node.size ?? 0,
      systemId,
      artworkPath: stem ? (artworkByStem.get(stem) ?? null) : null,
    });
  }

  roms.sort((a, b) => a.title.localeCompare(b.title));
  return roms;
}

export async function streamGitHubFileBytes(
  config: GitHubRepoConfig,
  repoPath: string,
  downloadUrl?: string | null,
  token?: string,
): Promise<ArrayBuffer> {
  const cleanToken = token?.trim();
  // When unauthenticated and downloadUrl exists, fetch raw directly; with token use GitHub Contents API raw accept
  if (!cleanToken && downloadUrl) {
    const directRes = await fetch(downloadUrl);
    if (directRes.ok) {
      return directRes.arrayBuffer();
    }
  }

  const encodedPath = repoPath
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  const apiUrl = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch || 'main')}`;

  const res = await fetch(apiUrl, {
    headers: buildGitHubHeaders(cleanToken, 'application/vnd.github.raw+json'),
  });
  if (!res.ok) {
    throw new Error(`Failed to stream ${repoPath} from GitHub (${res.status}).`);
  }
  return res.arrayBuffer();
}

export async function streamGitHubRepoRom(
  config: GitHubRepoConfig,
  item: GitHubRomCatalogItem,
  token?: string,
): Promise<{ game: GameEntry; romBytes: ArrayBuffer }> {
  const romBytes = await streamGitHubFileBytes(config, item.path, null, token);
  if (romBytes.byteLength === 0) {
    throw new Error(`GitHub returned an empty file for ${item.fileName}.`);
  }

  const coverUrl =
    !token?.trim() && item.artworkPath
      ? getGitHubRawFileUrl(config, item.artworkPath)
      : null;

  const game = buildOnlineGameEntry({
    id: `online_gh_${item.systemId}_${item.path.replace(/[^a-zA-Z0-9_-]+/g, '_')}`,
    title: item.title,
    fileName: item.fileName,
    systemId: item.systemId,
    sizeBytes: romBytes.byteLength,
    coverUrl,
    notes: `Streamed online from github.com/${config.owner}/${config.repo} (${item.path})`,
  });

  return { game, romBytes };
}

export async function downloadGitHubFileAsBrowserFile(
  item: GitHubContentItem,
): Promise<File> {
  if (!item.downloadUrl) {
    throw new Error('This repository item does not expose a direct download URL.');
  }
  const res = await fetch(item.downloadUrl);
  if (!res.ok) {
    throw new Error(`Failed to download ${item.name} (${res.status}).`);
  }
  const blob = await res.blob();
  return new File([blob], item.name, { type: blob.type || 'application/octet-stream' });
}

export async function fetchGitHubFilePreviewText(
  config: GitHubRepoConfig,
  item: GitHubContentItem,
  token?: string,
): Promise<string> {
  const buf = await streamGitHubFileBytes(
    config,
    item.path,
    item.downloadUrl,
    token,
  );
  const text = new TextDecoder().decode(buf);
  return text.length > 24000 ? text.slice(0, 24000) + '\n\n... (truncated)' : text;
}
