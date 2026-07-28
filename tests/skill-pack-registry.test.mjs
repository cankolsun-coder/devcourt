import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SkillPackRegistry, parseFrontmatter } from '../src/skill-pack-registry.mjs';

const appRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

test('loads the complete Claude-compatible built-in skill catalog',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'devcourt-skills-'));
  const registry=new SkillPackRegistry({appRoot,platformHome:home});
  const catalog=await registry.catalog({enabledSkillIds:['technical-seo','design-system']});
  assert.equal(catalog.length,17);
  assert.equal(catalog.find(x=>x.id==='technical-seo').enabled,true);
  assert.equal(catalog.find(x=>x.id==='commerce-architect').compatibleWithClaudeCode,true);
  assert.match(catalog.find(x=>x.id==='growth-marketing').instructions,/kanıt|evidence/i);
});

test('installs a safe local skill and exports it to .claude/skills',async()=>{
  const home=await mkdtemp(path.join(tmpdir(),'devcourt-skills-home-'));
  const source=await mkdtemp(path.join(tmpdir(),'devcourt-skill-source-'));
  await writeFile(path.join(source,'SKILL.md'),'---\nname: custom-review\ndescription: Custom review skill\n---\n# Custom Review\nUse evidence.\n');
  await writeFile(path.join(source,'devcourt.json'),JSON.stringify({id:'custom-review',displayName:'Custom Review',category:'quality',modes:['audit','advisory'],domains:['quality'],compatibleWithClaudeCode:true}));
  const registry=new SkillPackRegistry({appRoot,platformHome:home});
  const installed=await registry.installFromDirectory(source);
  assert.equal(installed.id,'custom-review');
  const project=await mkdtemp(path.join(tmpdir(),'devcourt-skill-project-'));
  const exported=await registry.exportClaudeCompatible('custom-review',project,{enabledSkillIds:['custom-review']});
  assert.match(await readFile(path.join(exported.destination,'SKILL.md'),'utf8'),/Custom Review/);
});

test('parses Claude skill frontmatter without executable configuration',()=>{
  assert.deepEqual(parseFrontmatter('---\nname: seo-audit\ndescription: "SEO review"\nversion: 2\n---\n# Skill'),{name:'seo-audit',description:'SEO review',version:2});
});
