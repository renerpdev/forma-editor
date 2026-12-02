export const siteImageByteLimit = 1_500_000;

// Only exact Forma media paths are eligible. Other URLs may contain the same
// substring in their path or query and must remain external.
const addresses = /(?:https?:)?\/\/[^\s"'`\\<>(){},]+|\/(?:api\/sites\/[\w-]+\/assets|media\/published\/[\w-]+)\/[a-f0-9]{64}[^\s"'`\\<>(){},]*/gi;
const media = /^\/(?:api\/sites\/([\w-]+)\/assets|media\/published\/([\w-]+))\/([a-f0-9]{64})$/;

export function rewriteSiteMedia(
  text: string,
  origin: string,
  replace: (site: string, sha: string, published: boolean, suffix: string) => string | undefined,
) {
  if (!text.includes('/api/sites/') && !text.includes('/media/published/')) return text;
  return text.replace(addresses, (address, index: number) => {
    if (address.startsWith('/') && !address.startsWith('//') && /[\w./%~-]/.test(text[index - 1] ?? '')) return address;
    let url: URL;
    try { url = new URL(address, origin); } catch { return address; }
    if (url.origin !== origin || url.username || url.password) return address;
    const match = media.exec(url.pathname);
    if (!match) return address;
    return replace(match[1] || match[2], match[3], !!match[2], url.search + url.hash) ?? address;
  });
}
