/** A transaction over Blueprint document data. Draft identities follow YAML aliases across records. */
type DocumentObject = Record<string, unknown> | unknown[];

function isDocumentObject(value: unknown): value is DocumentObject {
  if (value === null
    || typeof value !== 'object') {
    return false;
  }
  return Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype
    || Object.getPrototypeOf(value) === null;
}

function read(object: DocumentObject, key: string): unknown {
  return (object as Record<string, unknown>)[key];
}

function write(object: DocumentObject, key: string, value: unknown): void {
  Object.defineProperty(object, key, { value, writable: true, enumerable: true, configurable: true });
}

function shallowCopy(object: DocumentObject): DocumentObject {
  return Array.isArray(object)
    ? Object.defineProperties(new Array(object.length), Object.getOwnPropertyDescriptors({ ...object }))
    : { ...object };
}

interface Draft {
  original: DocumentObject;
  proxy: DocumentObject;
  copy?: DocumentObject;
}

export function beginBlueprintTransaction<Model extends object>(model: Model) {
  const drafts = new WeakMap<DocumentObject, Draft>();
  const opaqueCopies = new WeakMap<object, object>();
  const opaqueSources = new WeakMap<object, object>();

  function view(value: unknown): unknown {
    if (!isDocumentObject(value)) {
      if (value === null
        || typeof value !== 'object') {
        return value;
      }
      const existing = opaqueCopies.get(value) ?? (opaqueSources.has(value) ? value : undefined);
      if (existing) {
        return existing;
      }
      let copy: object;
      if (value instanceof Map) {
        copy = new Map(value);
      } else if (value instanceof Set) {
        copy = new Set(value);
      } else {
        copy = structuredClone(value);
      }
      opaqueCopies.set(value, copy);
      opaqueSources.set(copy, value);
      return copy;
    }
    const existing = drafts.get(value);
    if (existing) {
      return existing.proxy;
    }

    // A separate target permits normal writes even when the shared original is frozen.
    const original = value;
    const target = Array.isArray(original) ? [] : {};
    const current = () => draft.copy ?? original;
    const writable = () => draft.copy ??= shallowCopy(original);
    const proxy: DocumentObject = new Proxy<DocumentObject>(target, {
      get: (_target, key, receiver) => view(Reflect.get(current(), key, receiver)),
      has: (_target, key) => Reflect.has(current(), key),
      ownKeys: () => Reflect.ownKeys(current()),
      getOwnPropertyDescriptor: (_target, key) => {
        const descriptor = Reflect.getOwnPropertyDescriptor(current(), key);
        if (!descriptor) {
          return undefined;
        }
        if (Array.isArray(target)
          && key === 'length') {
          return { ...descriptor, writable: true };
        }
        return { ...descriptor, configurable: true };
      },
      set: (_target, key, next) => {
        const value = isDocumentObject(next) ? drafts.get(next)?.original ?? next : next;
        const fields = current();
        if (Object.hasOwn(fields, key)
          && Object.is(Reflect.get(fields, key), value)) {
          return true;
        }
        return Reflect.set(writable(), key, value);
      },
      deleteProperty: (_target, key) => Reflect.deleteProperty(writable(), key),
      defineProperty: (_target, key, descriptor) => Reflect.defineProperty(writable(), key, descriptor),
    });
    const draft: Draft = { original, proxy };
    drafts.set(original, draft);
    drafts.set(proxy, draft);
    return proxy;
  }

  function resolve<Value>(value: Value): Value {
    // Read through drafts, including any nested aliases that were never accessed on a write path.
    type Resolved = { value?: object; backReference?: () => object };
    const resolved = new WeakMap<object, Resolved>();

    function visit(input: unknown): unknown {
      if (input === null
        || typeof input !== 'object') {
        return input;
      }
      const draft = isDocumentObject(input) ? drafts.get(input) : undefined;
      const original = draft?.original ?? opaqueSources.get(input) ?? input;
      const current = draft?.copy ?? opaqueCopies.get(original) ?? original;
      const visited = resolved.get(original);
      if (visited) {
        return visited.value ?? visited.backReference?.();
      }

      const entry: Resolved = {};
      resolved.set(original, entry);
      if (current instanceof Set) {
        const copy = new Set<unknown>();
        entry.backReference = () => copy;
        let changed = false;
        for (const member of current) {
          const child = visit(member);
          copy.add(child);
          changed ||= !Object.is(child, member);
        }
        entry.value = changed ? copy : current;
      } else if (current instanceof Map) {
        const copy = new Map<unknown, unknown>();
        entry.backReference = () => copy;
        let changed = false;
        for (const [key, member] of current) {
          const nextKey = visit(key);
          const child = visit(member);
          copy.set(nextKey, child);
          changed ||= !Object.is(nextKey, key) || !Object.is(child, member);
        }
        entry.value = changed ? copy : current;
      } else if (isDocumentObject(current)) {
        entry.value = resolveFields(current, entry, draft);
      } else {
        entry.value = current;
      }
      return entry.value;
    }

    function resolveFields(current: DocumentObject, entry: Resolved, draft?: Draft): DocumentObject {
      // Supply a shell on a back-reference, while leaving acyclic unchanged branches shared.
      let shell: DocumentObject | undefined;
      entry.backReference = () => shell ??= shallowCopy(current);
      let result = current;
      const keys = Object.keys(current);
      for (const key of keys) {
        const previous = read(current, key);
        const child = visit(previous);
        if (!Object.is(previous, child)) {
          if (result === current) {
            result = shallowCopy(current);
          }
          write(result, key, child);
        }
      }
      if (shell) {
        return Object.assign(shell, result);
      }
      if (draft?.copy) {
        // Reuse a reversed edit only when every resolved child still has its original identity.
        // An equal authored replacement remains distinct and can split an alias.
        const { original } = draft;
        const originalKeys = Object.keys(original);
        const sameLength = !Array.isArray(original)
          || original.length === (result as unknown[]).length;
        if (sameLength
          && keys.length === originalKeys.length
          && keys.every((key, index) =>
            key === originalKeys[index]
            && Object.is(read(result, key), read(original, key)),
          )) {
          return original;
        }
      }
      return result;
    }

    return visit(value) as Value;
  }

  const working = view(model) as Model;
  return { working, commit: () => resolve(working), copy: <Value>(value: Value) => structuredClone(resolve(value)) };
}
