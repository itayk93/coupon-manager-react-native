import {describe,it,expect} from 'vitest';
import fs from 'node:fs';
const read=(p:string)=>fs.readFileSync(p,'utf8');
describe('privacy disclosure and AI log minimization',()=>{
 it('does not log coupon payload, source URLs, output or provider raw body',()=>{
  const s=read('supabase/functions/parse-coupon/index.ts');
  expect(s).not.toContain('inputPreview:');
  expect(s).not.toMatch(/console\.(?:log|error)\([^;]*(?:outputText|rawText|sourceUrl)/s);
  expect(s.match(/store: false/g)).toHaveLength(2);
 });
 it('does not log parsed usage response content',()=>{
  const s=read('supabase/functions/parse-usage-screenshot/index.ts');
  expect(s).not.toContain('content: (payload.choices');
  expect(s.match(/store: false/g)).toHaveLength(2);
  expect(s).toContain('finishReason,');
 });
 it('keeps AI permission separate from external agents and vendor retention',()=>{
  const s=read('src/screens/content/PrivacyScreen.tsx');
  for(const part of ['OpenAI','24 שעות','30 יום','אייג׳נט','אינה יוצרת חיבור','אינו מחזיר מידע','https://developers.openai.com/api/docs/guides/your-data'])expect(s).toContain(part);
  expect(read('src/lib/consent.ts')).toContain("'4.0'");
  expect(read('src/lib/aiConsentRecord.ts')).toContain('coupon-openai-v1');
 });
});
