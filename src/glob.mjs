function escapeRegex(value) {
  return value.replace(/[|\\{}()[\]^$+?.]/g, '\\$&');
}

export function globToRegExp(pattern) {
  const normalized = pattern.replaceAll('\\', '/').replace(/^\.\//, '');
  let output = '^';

  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    const next = normalized[index + 1];

    if (character === '*' && next === '*') {
      const after = normalized[index + 2];
      if (after === '/') {
        output += '(?:.*/)?';
        index += 2;
      } else {
        output += '.*';
        index += 1;
      }
      continue;
    }

    if (character === '*') {
      output += '[^/]*';
      continue;
    }

    if (character === '?') {
      output += '[^/]';
      continue;
    }

    output += escapeRegex(character);
  }

  return new RegExp(`${output}$`);
}

export function matchesAnyGlob(path, patterns = []) {
  const normalizedPath = path.replaceAll('\\', '/').replace(/^\.\//, '');
  return patterns.some((pattern) => globToRegExp(pattern).test(normalizedPath));
}
