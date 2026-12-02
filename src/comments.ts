import {cloudUser} from './cloudClient';
import type { Component, Editor, SymbolToUpOptions } from 'grapesjs';
import { breakpoints, id, type Device } from './model';
import { mentionsPerson, trimComment, validMentions, type CommentContent, type CommentLocation } from '../shared/commentMentions';

export interface CommentAnchor {
  // Page-width fraction and document Y are also the fallback when the target disappears.
  x: number;
  y: number;
  target?: { key: string; x: number; y: number };
}

export interface CommentMessage extends CommentContent { authorId?: string; id: string; author: string; createdAt: string }
export interface CommentThread {
  authorId?: string;
  id: string;
  anchor: CommentAnchor;
  device: Device;
  entryId?: string;
  resolved: boolean;
  messages: CommentMessage[];
}
export interface CommentDraft { anchor: CommentAnchor; element?: Component }
export interface CommentFocus extends CommentLocation { scroll: boolean }

export const anchorKey = 'formaCommentAnchor';
export const commentsKey = 'formaComments';
export const noComments: CommentThread[] = [];

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const text = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

function validAnchor(value: unknown) {
  if (!object(value) || !finite(value.x) || !finite(value.y)) return false;
  const target = value.target;
  return target === undefined || (object(target) && text(target.key) && finite(target.x) && finite(target.y) &&
    target.x >= 0 && target.x <= 1 && target.y >= 0 && target.y <= 1);
}

export function validComments(input: unknown): boolean {
  if (input === undefined) return true;
  return Array.isArray(input) && input.every(thread => object(thread) && text(thread.id) && validAnchor(thread.anchor) &&
    typeof thread.device === 'string' && Object.hasOwn(breakpoints, thread.device) &&
    (thread.entryId === undefined || text(thread.entryId)) && typeof thread.resolved === 'boolean' &&
    Array.isArray(thread.messages) && thread.messages.length > 0 &&
    thread.messages.every(message => object(message) && text(message.id) && text(message.author) && text(message.text) &&
      validMentions(message.text as string,message.mentions) && text(message.createdAt) && Number.isFinite(Date.parse(message.createdAt))) &&
    new Set(thread.messages.map(message => message.id)).size === thread.messages.length) &&
    new Set(input.map(thread => thread.id)).size === input.length;
}

export function threadMentionsUser(thread: CommentThread, userId?: string) {
  return thread.messages.some(message=>mentionsPerson(message,userId));
}

export function newCommentMessage(value: CommentContent | string): CommentMessage {
  const user=cloudUser();
  return { id: id(), author: user?.name??'Editor local', ...(user&&{authorId:user.id}), ...trimComment(value), createdAt: new Date().toISOString() };
}

export function newCommentThread(anchor: CommentAnchor, value: CommentContent | string, device: Device, entryId?: string): CommentThread {
  const user = cloudUser();
  return { id: id(), ...(user && { authorId: user.id }), device, ...(entryId && { entryId }), anchor, resolved: false, messages: [newCommentMessage(value)] };
}

export function postComment(editor: Editor, pageId: string, draft: CommentDraft, value: CommentContent | string, device: Device, entryId?: string) {
  const root = editor.Pages.get(pageId)?.getMainComponent();
  if (!root || !(typeof value === 'string' ? value : value.text).trim()) return;
  const anchor = { ...draft.anchor };
  if (anchor.target && draft.element?.parents().includes(root)) {
    const key = draft.element.get(anchorKey) ?? anchor.target.key;
    if (!draft.element.get(anchorKey)) draft.element.set(anchorKey, key, { noPropagate: true } as SymbolToUpOptions);
    anchor.target = { ...anchor.target, key };
  } else delete anchor.target;
  const thread = newCommentThread(anchor, value, device, entryId);
  root.set(commentsKey, [...(root.get(commentsKey) ?? []), thread]);
  return thread;
}

function editThread(editor: Editor, pageId: string, threadId: string, change: (item: CommentThread) => CommentThread) {
  const root = editor.Pages.get(pageId)?.getMainComponent();
  const threads: CommentThread[] = root?.get(commentsKey) ?? [];
  if (!threads.some(item => item.id === threadId)) return;
  root?.set(commentsKey, threads.map(item => item.id === threadId ? change(item) : item));
}

export function replyToComment(editor: Editor, pageId: string, threadId: string, value: CommentContent | string) {
  if ((typeof value === 'string' ? value : value.text).trim())
    editThread(editor, pageId, threadId, item => ({ ...item, messages: [...item.messages, newCommentMessage(value)] }));
}

export function resolveComment(editor: Editor, pageId: string, threadId: string) {
  editThread(editor, pageId, threadId, item => ({ ...item, resolved: !item.resolved }));
}
