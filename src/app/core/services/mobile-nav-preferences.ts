import { Injectable, signal } from '@angular/core';

export const MAX_BOTTOM_NAV_ITEMS = 5;
export const MIN_BOTTOM_NAV_ITEMS = 1;

export interface MobileNavShortcutContext {
  userUuid?: string | null;
  companyUuid?: string | null;
  roleUuid?: string | null;
}

export interface MobileNavItemLike {
  key: string;
  route: string;
}

const STORAGE_KEY_PREFIX = 'ats_mobile_bottom_nav';

const DEFAULT_PRIORITY_ROUTES: readonly string[] = [
  'dashboard',
  'new-order',
  'customers',
  'delivery',
  'orders',
];

@Injectable({
  providedIn: 'root',
})
export class MobileNavPreferences {
  private readonly revision = signal<number>(0);

  public resolveBottomNavItems<T extends MobileNavItemLike>(
    permittedItems: T[],
    context: MobileNavShortcutContext
  ): T[] {
    this.revision();

    if (permittedItems.length === 0) {
      return [];
    }

    const savedKeys = this.readSavedKeys(context);
    if (savedKeys) {
      const permittedByKey = new Map<string, T>();
      for (const item of permittedItems) {
        if (!permittedByKey.has(item.key)) {
          permittedByKey.set(item.key, item);
        }
      }

      const resolved: T[] = [];
      const seen = new Set<string>();
      for (const key of savedKeys) {
        if (seen.has(key)) {
          continue;
        }
        const match = permittedByKey.get(key);
        if (match) {
          seen.add(key);
          resolved.push(match);
          if (resolved.length >= MAX_BOTTOM_NAV_ITEMS) {
            break;
          }
        }
      }

      if (resolved.length >= MIN_BOTTOM_NAV_ITEMS) {
        return resolved;
      }
    }

    return this.buildDefaultItems(permittedItems);
  }

  public hasCustomPreferences(context: MobileNavShortcutContext): boolean {
    this.revision();
    return this.readSavedKeys(context) !== null;
  }

  public toggleShortcut(
    itemKey: string,
    permittedItems: MobileNavItemLike[],
    context: MobileNavShortcutContext
  ): boolean {
    const isPermitted = permittedItems.some((item) => item.key === itemKey);
    if (!isPermitted) {
      return false;
    }

    const currentKeys = this.resolveBottomNavItems(permittedItems, context).map((item) => item.key);
    const exists = currentKeys.includes(itemKey);

    if (exists) {
      if (currentKeys.length <= MIN_BOTTOM_NAV_ITEMS) {
        return false;
      }
      const nextKeys = currentKeys.filter((key) => key !== itemKey);
      this.saveKeys(context, nextKeys);
      return true;
    }

    if (currentKeys.length >= MAX_BOTTOM_NAV_ITEMS) {
      return false;
    }

    this.saveKeys(context, [...currentKeys, itemKey]);
    return true;
  }

  public moveShortcut(
    itemKey: string,
    direction: 'up' | 'down',
    permittedItems: MobileNavItemLike[],
    context: MobileNavShortcutContext
  ): boolean {
    const currentKeys = this.resolveBottomNavItems(permittedItems, context).map((item) => item.key);
    const index = currentKeys.indexOf(itemKey);
    if (index === -1) {
      return false;
    }

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentKeys.length) {
      return false;
    }

    const nextKeys = [...currentKeys];
    const [moved] = nextKeys.splice(index, 1);
    nextKeys.splice(targetIndex, 0, moved);

    this.saveKeys(context, nextKeys);
    return true;
  }

  public resetDefaults(context: MobileNavShortcutContext): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(this.buildStorageKey(context));
      }
    } catch {
      // Ignore storage access errors
    }
    this.revision.update((v) => v + 1);
  }

  private buildDefaultItems<T extends MobileNavItemLike>(permittedItems: T[]): T[] {
    const picked: T[] = [];
    const pickedKeys = new Set<string>();

    for (const priority of DEFAULT_PRIORITY_ROUTES) {
      if (picked.length >= MAX_BOTTOM_NAV_ITEMS) {
        break;
      }
      const match = permittedItems.find((item) => {
        if (pickedKeys.has(item.key)) {
          return false;
        }
        return (
          item.route.trim().toLowerCase() === priority ||
          item.key.trim().toLowerCase() === priority
        );
      });
      if (match) {
        pickedKeys.add(match.key);
        picked.push(match);
      }
    }

    for (const item of permittedItems) {
      if (picked.length >= MAX_BOTTOM_NAV_ITEMS) {
        break;
      }
      if (!pickedKeys.has(item.key)) {
        pickedKeys.add(item.key);
        picked.push(item);
      }
    }

    return picked;
  }

  private buildStorageKey(context: MobileNavShortcutContext): string {
    const user = context.userUuid?.trim() || 'anon';
    const company = context.companyUuid?.trim() || 'none';
    const role = context.roleUuid?.trim() || 'default';
    return `${STORAGE_KEY_PREFIX}:${user}:${company}:${role}`;
  }

  private readSavedKeys(context: MobileNavShortcutContext): string[] | null {
    try {
      if (typeof localStorage === 'undefined') {
        return null;
      }
      const raw = localStorage.getItem(this.buildStorageKey(context));
      if (!raw) {
        return null;
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return null;
      }

      const validKeys = parsed.filter(
        (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0
      );

      return validKeys.length > 0 ? validKeys : null;
    } catch {
      return null;
    }
  }

  private saveKeys(context: MobileNavShortcutContext, keys: string[]): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(this.buildStorageKey(context), JSON.stringify(keys));
      }
    } catch {
      // Ignore storage write errors
    }
    this.revision.update((v) => v + 1);
  }
}
