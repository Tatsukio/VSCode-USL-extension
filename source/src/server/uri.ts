// file URI <-> path, enough for local files (Windows drive letters included).
export const URI = {
  toPath(uri: string): string {
    if (!uri.startsWith('file://')) return uri;
    let p = decodeURIComponent(uri.slice('file://'.length));
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1).replace(/\//g, '\\');   // /e:/x -> e:\x
    return p;
  },
  fromPath(p: string): string {
    let s = p.replace(/\\/g, '/');
    if (/^[A-Za-z]:/.test(s)) s = '/' + s[0].toLowerCase() + s.slice(1);
    return 'file://' + s.split('/').map((seg, i) => (i === 1 && /^[a-z]:$/.test(seg)) ? seg.replace(':', '%3A') : encodeURIComponent(seg)).join('/');
  },
};
