import assert from 'node:assert/strict';
import test from 'node:test';
import { editCommentText, insertMention, mentionQuery, mentionsPerson, replaceCommentText, trimComment, validMentions } from '../shared/commentMentions.ts';
import { mergeResource } from '../shared/mergeResource.ts';

const ana = { id:'one', name:'Ana Pérez', username:null };
test('concurrent edits cannot detach a mention from the text to which it belongs',()=>{
  const key='message/home/thread/first', base={ id:'first',text:'@Ana' };
  const ours=JSON.stringify({...base,mentions:[{userId:'ana',start:0,end:4}]});
  const theirs=JSON.stringify({...base,text:'@Sol'});
  assert.deepEqual(mergeResource(JSON.stringify(base),ours,theirs,key),{value:ours,conflict:true});
  assert.equal(mergeResource(JSON.stringify(base),ours,JSON.stringify({...base,author:'Renamed'}),key).conflict,false);
});
test('mention identities follow textarea edits, trimming and emoji without linking plain text', () => {
  const source = {text:'  👋 @An'};
  const first = insertMention(source,mentionQuery(source,source.text.length),ana).content;
  assert.equal(first.text,'  👋 @Ana Pérez ');
  const typed = replaceCommentText(first,first.text.length,first.text.length,'@An');
  const both = insertMention(typed,mentionQuery(typed,typed.text.length),{...ana,id:'two'}).content;
  assert.deepEqual(both.mentions.map(m=>m.userId),['one','two']);
  const remaining = editCommentText(both,'  👋 @Ana Pérez ',5);
  assert.deepEqual(remaining.mentions.map(m=>m.userId),['two']);
  const trimmed = trimComment(remaining);
  assert.equal(trimmed.text,'👋 @Ana Pérez');
  assert.equal(trimmed.text.slice(trimmed.mentions[0].start,trimmed.mentions[0].end),'@Ana Pérez');
  assert(validMentions(trimmed.text,trimmed.mentions));
  assert(mentionsPerson(trimmed,'two')); assert(!mentionsPerson(trimmed,'one'));
  const changed = editCommentText(trimmed,'👋 @Anna Pérez',7);
  assert(!mentionsPerson(changed,'two'));
  assert.equal(mentionQuery({text:'hola@example.com'},16),undefined);
  assert.equal(mentionQuery(first,first.text.length),undefined);
  assert.equal(mentionsPerson({text:'@Ana Pérez'},'one'),false);
});

test('invalid mention ranges are rejected, including overlap and references outside a token', () => {
  const text='@Ana y @Sol';
  assert(validMentions(text,undefined));
  assert(validMentions(text,[{userId:'a',start:0,end:4},{userId:'b',start:7,end:11}]));
  for (const list of [[{userId:'a',start:0,end:50}], [{userId:'a',start:1,end:3}],
    [{userId:'a',start:0,end:4},{userId:'b',start:0,end:4}], [{userId:'a',start:0,end:1}],
    [{userId:'',start:0,end:4}], [{userId:'a',start:0,end:5}], 'a']) assert(!validMentions(text,list));
});
