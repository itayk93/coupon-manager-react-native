const fs = require('fs');
const path = require('path');

const LUCIDE = 'lucide-react-native';

/** Every exported icon name -> its file, read from the installed package. */
function lucideIconFiles() {
  const index = path.join(
    path.dirname(require.resolve(LUCIDE, { paths: [__dirname] })),
    '../esm/lucide-react-native.mjs',
  );
  const files = new Map();
  for (const [, names, file] of fs
    .readFileSync(index, 'utf8')
    .matchAll(/export \{([^}]+)\} from '\.\/icons\/([^']+)\.mjs'/g)) {
    for (const [, name] of names.matchAll(/default as (\w+)/g)) files.set(name, file);
  }
  return files;
}

/**
 * Metro does not tree-shake, so `import { Bell } from "lucide-react-native"`
 * packs all of the library's icons (about 1.9MB of JS) for the hundred or so
 * we draw. This points each import at that icon's own file. Names it does not
 * know (types, helpers) keep the original import.
 */
function directLucideImports({ types: t }) {
  const files = lucideIconFiles();
  return {
    name: 'direct-lucide-imports',
    visitor: {
      ImportDeclaration(node) {
        if (node.node.source.value !== LUCIDE || node.node.importKind === 'type') return;
        const direct = [];
        const rest = [];
        for (const item of node.node.specifiers) {
          const file =
            t.isImportSpecifier(item) && item.importKind !== 'type' && files.get(item.imported.name);
          if (!file) rest.push(item);
          else
            direct.push(
              t.importDeclaration(
                [t.importDefaultSpecifier(item.local)],
                t.stringLiteral(`${LUCIDE}/icons/${file}`),
              ),
            );
        }
        if (!direct.length) return;
        if (rest.length) direct.push(t.importDeclaration(rest, node.node.source));
        node.replaceWithMultiple(direct);
      },
    },
  };
}

module.exports = function(api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [directLucideImports]
  };
};
