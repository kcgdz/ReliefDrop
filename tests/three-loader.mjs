export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') {
    return nextResolve(
      new URL('../node_modules/three/build/three.module.js', import.meta.url).href,
      context
    );
  }

  if (specifier.startsWith('three/addons/')) {
    return nextResolve(
      new URL(
        '../node_modules/three/examples/jsm/' +
        specifier.slice('three/addons/'.length),
        import.meta.url
      ).href,
      context
    );
  }

  return nextResolve(specifier, context);
}
