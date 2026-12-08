/**
 * Every `*.json` file in this folder is a namespace (file name = namespace name).
 * Adding a namespace = adding the same file to every language folder; nothing to register.
 */
const modules = import.meta.glob<Record<string, unknown>>('./*.json', {
  eager: true,
  import: 'default',
});

const bundle: Record<string, Record<string, unknown>> = {};
for (const [path, resources] of Object.entries(modules)) {
  const ns = path.slice(2, -5);
  bundle[ns] = resources;
}

export default bundle;
