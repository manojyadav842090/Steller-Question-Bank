import { ExamVerticalName } from './question';

export type UserRole = 'Admin' | 'SME';

export interface TeamUser {
  user_id: string;
  full_name: string;
  role: UserRole;
  default_vertical: ExamVerticalName;
}

export const STORAGE_CURRENT_USER_KEY = 'stellar_team_user_profile_v1';

export function isAdminUser(user: TeamUser | null | undefined): boolean {
  return Boolean(user && user.role === 'Admin');
}

export function loadStoredTeamUser(): TeamUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_CURRENT_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TeamUser>;
    if (
      !parsed ||
      typeof parsed.user_id !== 'string' ||
      !parsed.user_id.trim() ||
      typeof parsed.full_name !== 'string' ||
      !parsed.full_name.trim()
    ) {
      return null;
    }
    const role: UserRole =
      String(parsed.role || '').trim().toLowerCase() === 'admin'
        ? 'Admin'
        : 'SME';
    const rawVertical = String(parsed.default_vertical || '').trim();
    const default_vertical: ExamVerticalName =
      rawVertical === 'Banking' ||
      rawVertical === 'SSC' ||
      rawVertical === 'Railway_UP'
        ? rawVertical
        : 'Banking';

    return {
      user_id: parsed.user_id.trim(),
      full_name: parsed.full_name.trim(),
      role,
      default_vertical,
    };
  } catch {
    return null;
  }
}

export function saveStoredTeamUser(user: TeamUser): void {
  try {
    const safeProfile: TeamUser = {
      user_id: user.user_id.trim(),
      full_name: user.full_name.trim(),
      role: user.role === 'Admin' ? 'Admin' : 'SME',
      default_vertical: user.default_vertical,
    };
    localStorage.setItem(STORAGE_CURRENT_USER_KEY, JSON.stringify(safeProfile));
  } catch {
    // Ignore storage errors
  }
}

export function clearStoredTeamUser(): void {
  try {
    localStorage.removeItem(STORAGE_CURRENT_USER_KEY);
  } catch {
    // Ignore storage errors
  }
}
