import { ALL_SUPPORTED_EXTENSIONS, getFileExtension } from '../domain/game';

export interface GitHubRepoConfig {
  owner: string;
  repo: string;
  branch: string;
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

export const DEFAULT_GITHUB_REPO: GitHubRepoConfig = {
  owner: 'daveanthony315',
  repo: 'THDRretrocade',
  branch: 'main',
};

const STORAGE_KEY = 'classic_arcade_github_repo_v1';

export function loadGitHubRepoConfig(): GitHubRepoConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_GITHUB_REPO;
    const parsed = JSON.parse(raw) as Partial<GitHubRepoConfig>;
    if (parsed.owner && parsed.repo) {
      return {
        owner: parsed.owner.trim(),
        repo: parsed.repo.trim(),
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

async function githubFetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
  });

  if (res.status === 404) {
    throw new Error('Repository or path not found (or repository is private).');
  }
  if (res.status === 403) {
    throw new Error(
      'GitHub API rate limit reached for this IP. Try again shortly.',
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
): Promise<{
  meta: GitHubRepoMeta;
  contents: GitHubContentItem[];
  commits: GitHubCommitItem[];
  releases: GitHubReleaseItem[];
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
  }>(base);

  const effectiveBranch = config.branch || rawMeta.default_branch || 'main';
  const encodedPath = path
    ? '/' +
      path
        .split('/')
        .filter(Boolean)
        .map(encodeURIComponent)
        .join('/')
    : '';

  const [rawContents, rawCommits, rawReleases] = await Promise.all([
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
    >(`${base}/contents${encodedPath}?ref=${encodeURIComponent(effectiveBranch)}`).catch(
      () => [],
    ),
    githubFetchJson<
      Array<{
        sha: string;
        html_url: string;
        commit: {
          message: string;
          author: { name: string; date: string };
        };
      }>
    >(`${base}/commits?sha=${encodeURIComponent(effectiveBranch)}&per_page=8`).catch(
      () => [],
    ),
    githubFetchJson<
      Array<{
        id: number;
        tag_name: string;
        name: string | null;
        published_at: string;
        html_url: string;
        assets: unknown[];
      }>
    >(`${base}/releases?per_page=5`).catch(() => []),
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

  return { meta, contents, commits, releases };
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
  item: GitHubContentItem,
): Promise<string> {
  if (!item.downloadUrl) {
    throw new Error('Preview unavailable for this file.');
  }
  const res = await fetch(item.downloadUrl);
  if (!res.ok) {
    throw new Error(`Unable to fetch ${item.name} (${res.status}).`);
  }
  const text = await res.text();
  return text.length > 24000 ? text.slice(0, 24000) + '\n\n... (truncated)' : text;
}
