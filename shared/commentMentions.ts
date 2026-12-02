export interface CommentMention { userId: string; start: number; end: number }
export interface CommentContent { text: string; mentions?: CommentMention[] }
export interface MentionPerson { id: string; name: string; username: string | null }
export interface CommentLocation { pageId: string; threadId: string; messageId?: string }

export function commentLink(site: string, { pageId, threadId, messageId }: CommentLocation) {
  return '#/sitios/' + encodeURIComponent(site) + '/revision/' + encodeURIComponent(pageId) + '/' + encodeURIComponent(threadId) +
    (messageId ? '/' + encodeURIComponent(messageId) : '');
}

// Textarea selections and string.slice both use UTF-16 offsets.
export function validMentions(text: string, mentions: unknown): mentions is CommentMention[] | undefined {
  if (mentions === undefined) return true;
  if (!Array.isArray(mentions)) return false;
  let previousEnd = 0;
  for (const mention of mentions) {
    if (!mention || typeof mention.userId !== 'string' || !/^[\w-]{1,100}$/.test(mention.userId) ||
        !Number.isSafeInteger(mention.start) || !Number.isSafeInteger(mention.end) ||
        mention.start < previousEnd || mention.end > text.length || mention.end <= mention.start + 1) return false;
    const token = text.slice(mention.start, mention.end);
    if (!token.startsWith('@') || !token.slice(1).trim() || token !== token.trimEnd() || /[\r\n]/.test(token)) return false;
    previousEnd = mention.end;
  }
  return true;
}

export function replaceCommentText(draft: CommentContent, start: number, end: number, insertion: string): CommentContent {
  const text = draft.text.slice(0,start) + insertion + draft.text.slice(end);
  const delta = insertion.length - (end - start);
  const mentions = (draft.mentions ?? []).flatMap(m => {
    if (m.end <= start) return [m];
    if (m.start >= end) return [{ ...m, start: m.start + delta, end: m.end + delta }];
    return [];
  }).filter(m => !/[\p{L}\p{M}\p{N}_]/u.test(text.charAt(m.end)) && !/[\p{L}\p{M}\p{N}_@]/u.test(text.charAt(m.start-1)));
  return mentions.length ? { text, mentions } : { text };
}

export function editCommentText(draft: CommentContent, text: string, caret: number) {
  if (draft.text === text) return draft;
  let start = 0, oldEnd = draft.text.length, end = text.length;
  while (start < caret && start < oldEnd && draft.text[start] === text[start]) start++;
  while (oldEnd > start && end > start && draft.text[oldEnd-1] === text[end-1]) { oldEnd--; end--; }
  return replaceCommentText(draft,start,oldEnd,text.slice(start,end));
}

export function trimComment(input: CommentContent | string): CommentContent {
  const draft = typeof input === 'string' ? { text: input } : input;
  const start = draft.text.length - draft.text.trimStart().length, text = draft.text.trim();
  const mentions = draft.mentions?.map(m => ({ ...m, start: m.start-start, end: m.end-start }));
  return mentions?.length ? { text, mentions } : { text };
}

export function mentionQuery(draft: CommentContent, caret: number) {
  const match = /(?:^|[^\p{L}\p{M}\p{N}_.@-])@([\p{L}\p{M}\p{N}._-]*(?: [\p{L}\p{M}\p{N}._-]+)*)$/u.exec(draft.text.slice(0,caret));
  if (!match) return;
  const query = match[1], start = caret-query.length-1;
  if (draft.mentions?.some(m => start >= m.start && start < m.end)) return;
  const suffix = /^[\p{L}\p{M}\p{N}._-]*/u.exec(draft.text.slice(caret))![0];
  return { query, start, end: caret+suffix.length };
}

export function insertMention(draft: CommentContent, range: { start: number; end: number }, person: MentionPerson) {
  const token = '@' + (person.username || person.name.trim().replace(/\s+/g,' ') || person.id);
  const tail = draft.text.slice(range.end);
  const insertion = token + (tail ? '' : ' ');
  const next = replaceCommentText(draft,range.start,range.end,insertion);
  const end = range.start+token.length;
  const mentions = [...(next.mentions ?? []), {userId:person.id, start:range.start, end}].sort((a,b)=>a.start-b.start);
  return { content: {text:next.text, mentions}, caret: end + (!tail || tail.startsWith(' ') ? 1 : 0) };
}

export function mentionsPerson(message: CommentContent, userId?: string) {
  return !!userId && Array.isArray(message.mentions) && message.mentions.some(mention => mention.userId === userId);
}
