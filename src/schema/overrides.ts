import { CANONICAL_CHANGELOG, LATEST_DATA_VERSION } from '@/data';
import type {
  ChangelogCatalog,
  Character,
  OverrideConflict,
  OverrideEntry,
  UserProfile,
} from '@/types';
import {
  areCharacterFieldValuesEqual,
  cloneValue,
  isPlainObject,
  isValidCharacterFieldPath,
  parseSafeDotPath,
} from './characterPaths';

export type CharacterOverridesMap = UserProfile['overrides']['characters'];

export interface ApplyCharacterOverridesResult {
  characters: Character[];
  customizedFieldsByChar: Record<string, string[]>;
  conflictsByChar: Record<string, OverrideConflict[]>;
}

function isUserProfile(
  target: CharacterOverridesMap | UserProfile
): target is UserProfile {
  return (
    isPlainObject(target) &&
    Object.hasOwn(target, 'schemaVersion') &&
    Object.hasOwn(target, 'overrides')
  );
}

/**
 * Reads a dot-path field value from a `Character` safely without prototype traversal.
 */
export function getCharacterFieldValue(character: Character, fieldPath: string): unknown {
  const segments = parseSafeDotPath(fieldPath);
  if (!segments) return undefined;

  let cursor: unknown = character;
  for (const segment of segments) {
    if (cursor === null || typeof cursor !== 'object') {
      return undefined;
    }
    const record = cursor as Record<string, unknown>;
    if (!Object.hasOwn(record, segment)) {
      return undefined;
    }
    cursor = record[segment];
  }
  return cursor;
}

/**
 * Immutably sets a valid dot-path field value on a `Character`.
 */
export function setCharacterFieldValue(
  character: Character,
  fieldPath: string,
  value: unknown
): Character {
  const segments = parseSafeDotPath(fieldPath);
  if (!segments || !isValidCharacterFieldPath(fieldPath)) {
    throw new Error(`Invalid or unsupported Character field path "${fieldPath}".`);
  }

  if (value === undefined) {
    return deleteCharacterFieldValue(character, fieldPath);
  }

  const root = cloneValue(character) as unknown as Record<string, unknown>;
  let cursor: Record<string, unknown> = root;

  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i]!;
    const existing = Object.hasOwn(cursor, seg) ? cursor[seg] : undefined;
    if (!isPlainObject(existing)) {
      cursor[seg] = {};
    }
    cursor = cursor[seg] as Record<string, unknown>;
  }

  const leaf = segments[segments.length - 1]!;
  cursor[leaf] = cloneValue(value);

  return root as unknown as Character;
}

/**
 * Immutably deletes an optional dot-path field (e.g. `benefits.damageBonus`, `traits.forceLeadSlot`)
 * from a `Character` and cleans up empty optional containers (`traits`, `investmentModifiers`).
 */
export function deleteCharacterFieldValue(character: Character, fieldPath: string): Character {
  const segments = parseSafeDotPath(fieldPath);
  if (!segments || !isValidCharacterFieldPath(fieldPath)) {
    throw new Error(`Invalid or unsupported Character field path "${fieldPath}".`);
  }

  const root = cloneValue(character) as unknown as Record<string, unknown>;
  const ancestors: Array<{ parent: Record<string, unknown>; key: string }> = [];
  let cursor: Record<string, unknown> = root;

  for (let i = 0; i < segments.length - 1; i += 1) {
    const seg = segments[i]!;
    if (!Object.hasOwn(cursor, seg) || !isPlainObject(cursor[seg])) {
      return root as unknown as Character;
    }
    ancestors.push({ parent: cursor, key: seg });
    cursor = cursor[seg] as Record<string, unknown>;
  }

  const leaf = segments[segments.length - 1]!;
  if (Object.hasOwn(cursor, leaf)) {
    delete cursor[leaf];
  }

  // Clean up empty optional intermediate containers
  for (let i = ancestors.length - 1; i >= 0; i -= 1) {
    const { parent, key } = ancestors[i]!;
    const child = parent[key];
    if (
      isPlainObject(child) &&
      Object.keys(child).length === 0 &&
      (key === 'traits' ||
        key === 'investmentModifiers' ||
        key === 'mindscapes' ||
        key === 'potentials')
    ) {
      delete parent[key];
    }
  }

  return root as unknown as Character;
}

/**
 * Finds the most recent changelog version in `CANONICAL_CHANGELOG` mentioning `characterId`
 * in `affectedCharacterIds`, falling back to `changelog.latestVersion` / `LATEST_DATA_VERSION`.
 */
export function resolveUpstreamChangelogVersion(
  characterId: string,
  changelog: ChangelogCatalog = CANONICAL_CHANGELOG
): string {
  for (const entry of changelog.entries) {
    if (entry.affectedCharacterIds?.includes(characterId)) {
      return entry.version;
    }
  }
  return changelog.latestVersion || LATEST_DATA_VERSION;
}

/**
 * Applies sparse per-field user overrides onto canonical characters without mutating inputs,
 * returning merged characters, customized dot-paths per character, and upstream conflicts
 * attributed with changelog versions.
 */
export function applyCharacterOverrides(
  canonical: readonly Character[],
  overrides: CharacterOverridesMap,
  changelog: ChangelogCatalog = CANONICAL_CHANGELOG
): ApplyCharacterOverridesResult {
  const characters: Character[] = [];
  const customizedFieldsByChar: Record<string, string[]> = {};
  const conflictsByChar: Record<string, OverrideConflict[]> = {};

  for (const canonicalChar of canonical) {
    const charOverrides = Object.hasOwn(overrides, canonicalChar.id)
      ? overrides[canonicalChar.id]
      : undefined;

    if (!charOverrides || Object.keys(charOverrides).length === 0) {
      characters.push(canonicalChar);
      continue;
    }

    const sortedPaths = Object.keys(charOverrides).sort((a, b) => {
      const depthDiff = a.split('.').length - b.split('.').length;
      return depthDiff !== 0 ? depthDiff : a.localeCompare(b);
    });

    let merged = cloneValue(canonicalChar);
    const customizedFields: string[] = [];
    const conflicts: OverrideConflict[] = [];

    for (const fieldPath of sortedPaths) {
      if (!isValidCharacterFieldPath(fieldPath)) continue;
      const entry = charOverrides[fieldPath];
      if (!entry) continue;

      const currentCanonicalBase = getCharacterFieldValue(canonicalChar, fieldPath);
      merged = setCharacterFieldValue(merged, fieldPath, entry.value);
      customizedFields.push(fieldPath);

      if (!areCharacterFieldValuesEqual(entry.baseAtEdit, currentCanonicalBase, fieldPath)) {
        conflicts.push({
          characterId: canonicalChar.id,
          fieldPath,
          userValue: cloneValue(entry.value),
          baseAtEdit: cloneValue(entry.baseAtEdit),
          currentCanonicalBase: cloneValue(currentCanonicalBase),
          editedAt: entry.editedAt,
          upstreamVersion: resolveUpstreamChangelogVersion(canonicalChar.id, changelog),
        });
      }
    }

    characters.push(merged);
    if (customizedFields.length > 0) {
      customizedFieldsByChar[canonicalChar.id] = customizedFields;
    }
    if (conflicts.length > 0) {
      conflictsByChar[canonicalChar.id] = conflicts;
    }
  }

  return {
    characters,
    customizedFieldsByChar,
    conflictsByChar,
  };
}

function keepUserOverrideInMap(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string,
  currentCanonicalBase: unknown
): CharacterOverridesMap {
  if (!Object.hasOwn(overrides, characterId)) return overrides;
  const charOverrides = overrides[characterId];
  if (!charOverrides || !Object.hasOwn(charOverrides, fieldPath)) return overrides;

  const existing = charOverrides[fieldPath]!;
  if (areCharacterFieldValuesEqual(existing.value, currentCanonicalBase, fieldPath)) {
    return acceptUpstreamBaseInMap(overrides, characterId, fieldPath);
  }

  const nextCharOverrides: Record<string, OverrideEntry> = {
    ...charOverrides,
    [fieldPath]: {
      ...existing,
      value: cloneValue(existing.value),
      baseAtEdit: cloneValue(currentCanonicalBase),
    },
  };

  return {
    ...overrides,
    [characterId]: nextCharOverrides,
  };
}

/**
 * Pure reducer resolving an upstream conflict by keeping the user's override value
 * and updating `baseAtEdit` to `currentCanonicalBase`.
 * Automatically deletes the override if the user's value already equals `currentCanonicalBase`.
 */
export function keepUserOverride(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string,
  currentCanonicalBase: unknown,
  now?: string
): CharacterOverridesMap;
export function keepUserOverride(
  profile: UserProfile,
  characterId: string,
  fieldPath: string,
  currentCanonicalBase: unknown,
  now?: string
): UserProfile;
export function keepUserOverride(
  target: CharacterOverridesMap | UserProfile,
  characterId: string,
  fieldPath: string,
  currentCanonicalBase: unknown,
  now: string = new Date().toISOString()
): CharacterOverridesMap | UserProfile {
  if (isUserProfile(target)) {
    const nextCharacters = keepUserOverrideInMap(
      target.overrides.characters,
      characterId,
      fieldPath,
      currentCanonicalBase
    );
    if (nextCharacters === target.overrides.characters) return target;
    return {
      ...target,
      overrides: {
        ...target.overrides,
        characters: nextCharacters,
      },
      updatedAt: now,
    };
  }
  return keepUserOverrideInMap(target, characterId, fieldPath, currentCanonicalBase);
}

function acceptUpstreamBaseInMap(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string
): CharacterOverridesMap {
  if (!Object.hasOwn(overrides, characterId)) return overrides;
  const charOverrides = overrides[characterId];
  if (!charOverrides || !Object.hasOwn(charOverrides, fieldPath)) return overrides;

  const nextCharOverrides = { ...charOverrides };
  delete nextCharOverrides[fieldPath];

  const nextOverrides = { ...overrides };
  if (Object.keys(nextCharOverrides).length === 0) {
    delete nextOverrides[characterId];
  } else {
    nextOverrides[characterId] = nextCharOverrides;
  }
  return nextOverrides;
}

/**
 * Pure reducer resolving an upstream conflict (or resetting a single customized field)
 * by removing the sparse override entry so canonical base takes effect.
 */
export function acceptUpstreamBase(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string,
  now?: string
): CharacterOverridesMap;
export function acceptUpstreamBase(
  profile: UserProfile,
  characterId: string,
  fieldPath: string,
  now?: string
): UserProfile;
export function acceptUpstreamBase(
  target: CharacterOverridesMap | UserProfile,
  characterId: string,
  fieldPath: string,
  now: string = new Date().toISOString()
): CharacterOverridesMap | UserProfile {
  if (isUserProfile(target)) {
    const nextCharacters = acceptUpstreamBaseInMap(
      target.overrides.characters,
      characterId,
      fieldPath
    );
    if (nextCharacters === target.overrides.characters) return target;
    return {
      ...target,
      overrides: {
        ...target.overrides,
        characters: nextCharacters,
      },
      updatedAt: now,
    };
  }
  return acceptUpstreamBaseInMap(target, characterId, fieldPath);
}

function setCharacterFieldOverrideInMap(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string,
  value: unknown,
  canonicalBase: unknown,
  editedAt: string
): CharacterOverridesMap {
  if (!parseSafeDotPath(fieldPath) || !isValidCharacterFieldPath(fieldPath)) {
    throw new Error(`Invalid or unsupported Character field path "${fieldPath}".`);
  }

  if (areCharacterFieldValuesEqual(value, canonicalBase, fieldPath)) {
    return acceptUpstreamBaseInMap(overrides, characterId, fieldPath);
  }

  const existingChar = Object.hasOwn(overrides, characterId)
    ? overrides[characterId] ?? {}
    : {};

  return {
    ...overrides,
    [characterId]: {
      ...existingChar,
      [fieldPath]: {
        value: cloneValue(value),
        baseAtEdit: cloneValue(canonicalBase),
        editedAt,
      },
    },
  };
}

/**
 * Pure reducer setting a sparse field-level override.
 * Auto-deletes the override (and cleans up empty character maps) if `value` equals `canonicalBase`.
 */
export function setCharacterFieldOverride(
  overrides: CharacterOverridesMap,
  characterId: string,
  fieldPath: string,
  value: unknown,
  canonicalBase: unknown,
  editedAt?: string
): CharacterOverridesMap;
export function setCharacterFieldOverride(
  profile: UserProfile,
  characterId: string,
  fieldPath: string,
  value: unknown,
  canonicalBase: unknown,
  editedAt?: string
): UserProfile;
export function setCharacterFieldOverride(
  target: CharacterOverridesMap | UserProfile,
  characterId: string,
  fieldPath: string,
  value: unknown,
  canonicalBase: unknown,
  editedAt: string = new Date().toISOString()
): CharacterOverridesMap | UserProfile {
  if (isUserProfile(target)) {
    const nextCharacters = setCharacterFieldOverrideInMap(
      target.overrides.characters,
      characterId,
      fieldPath,
      value,
      canonicalBase,
      editedAt
    );
    if (nextCharacters === target.overrides.characters) return target;
    return {
      ...target,
      overrides: {
        ...target.overrides,
        characters: nextCharacters,
      },
      updatedAt: editedAt,
    };
  }
  return setCharacterFieldOverrideInMap(
    target,
    characterId,
    fieldPath,
    value,
    canonicalBase,
    editedAt
  );
}

/**
 * Removes all overrides for a single character.
 */
export function resetCharacterOverrides(
  overrides: CharacterOverridesMap,
  characterId: string,
  now?: string
): CharacterOverridesMap;
export function resetCharacterOverrides(
  profile: UserProfile,
  characterId: string,
  now?: string
): UserProfile;
export function resetCharacterOverrides(
  target: CharacterOverridesMap | UserProfile,
  characterId: string,
  now: string = new Date().toISOString()
): CharacterOverridesMap | UserProfile {
  if (isUserProfile(target)) {
    if (!Object.hasOwn(target.overrides.characters, characterId)) return target;
    const nextCharacters = { ...target.overrides.characters };
    delete nextCharacters[characterId];
    return {
      ...target,
      overrides: {
        ...target.overrides,
        characters: nextCharacters,
      },
      updatedAt: now,
    };
  }

  if (!Object.hasOwn(target, characterId)) return target;
  const next = { ...target };
  delete next[characterId];
  return next;
}

/**
 * Clears all character overrides.
 */
export function resetAllCharacterOverrides(
  overrides: CharacterOverridesMap,
  now?: string
): CharacterOverridesMap;
export function resetAllCharacterOverrides(profile: UserProfile, now?: string): UserProfile;
export function resetAllCharacterOverrides(
  target: CharacterOverridesMap | UserProfile,
  now: string = new Date().toISOString()
): CharacterOverridesMap | UserProfile {
  if (isUserProfile(target)) {
    if (Object.keys(target.overrides.characters).length === 0) return target;
    return {
      ...target,
      overrides: {
        ...target.overrides,
        characters: {},
      },
      updatedAt: now,
    };
  }
  return Object.keys(target).length === 0 ? target : {};
}
