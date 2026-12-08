import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const skillDir = fileURLToPath(new URL('../skills/universal-web-qa', import.meta.url));

describe('Agent Skill package', () => {
  it('has valid YAML frontmatter with a matching name', async () => {
    const contents = await readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
    const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(contents);
    expect(match).not.toBeNull();

    const frontmatter = match?.[1] ?? '';
    expect(frontmatter).toMatch(/^name:\s*universal-web-qa\s*$/m);
    expect(frontmatter).toMatch(/^description:\s*\S+/m);
    expect(frontmatter).toMatch(/^license:\s*Apache-2\.0\s*$/m);
  });

  it('ships the reference documents', async () => {
    for (const reference of ['architecture.md', 'project-discovery.md', 'scanning.md', 'reporting.md', 'safety.md']) {
      await expect(access(path.join(skillDir, 'references', reference))).resolves.toBeUndefined();
    }
  });
});
