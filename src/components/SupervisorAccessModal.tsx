import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  RefreshCw,
  Users,
  UserCheck,
  Lock,
  FolderOpen,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import {
  LOCAL_TEST_URM_NETWORK_PATH,
  UrmUserRole,
  detectOsUsername,
  ensureDefaultUrmPathAndInitialSync,
  fetchAllDepartmentStatsFromUrmFolder,
  findOrRestoreEmployeeAccountFromNetwork,
  formatPersonFullName,
  getDirectoryHandleFromIdb,
  getProfileSupervisorCaption,
  getRoleDisplayLabel,
  getRoleShortLabel,
  hasNativeUrmIpcBridge,
  isAccountUnassigned,
  isSupervisorRole,
  loadUrmSyncConfig,
  migrateOrgAccountsHierarchy,
  normalizeOrgAccountRecord,
  pickAndConnectUrmFolder,
  publishOrgConfigToNetworkFolder,
  pullOrgConfigFromNetworkFolder,
  resolveAccountRole,
  saveUrmSyncConfig,
  verifySupervisorAccessCode,
} from '../utils/urmStatSync';
import { saveSenderNameToStorage } from '../utils/cardSharing';
import { MtsDropdownSelect } from './MtsDropdownSelect';

export type PinLength = 4;

export interface SupervisorAccount {
  login: string;
  password?: string;
  fullName?: string;
  groupLeaderName?: string;
  vsLogin?: string;
  rgLogin?: string;
  secretPin?: string;
  pinLength?: number;
  createdAt?: number;
  isSupervisorReader?: boolean;
  role?: UrmUserRole;
  windowsLogin?: string;
}

interface SupervisorAccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSession: SupervisorAccount | null;
  isSupervisorReader?: boolean;
  onLoginSuccess: (account: SupervisorAccount) => void;
  onLogout: () => void;
  requireAuth?: boolean;
  onSecretDevCode?: () => void;
}

type ModalTab = 'profile' | 'team_roles' | 'login' | 'register';

const STORAGE_ACCOUNTS_LIST_KEY = 'mts_supervisor_accounts_list_v1';
const STORAGE_ACTIVE_SESSION_KEY = 'mts_urm_active_account_session_v1';
const STORAGE_USER_PREFS_PREFIX = 'mts_user_personal_prefs_v1_';

const TRACKED_PERSONAL_STORAGE_KEYS = [
  'mts_retention_settings_v1',
  'mts_urm_stat_sync_config_v1',
  'mts_group_kpi_targets_v1',
  'mts_shift_stats_col_widths_v7',
  'mts_shift_stats_visible_cols_v1',
  'mts_saved_table_expanded',
  'mts_urm_dev_branch_mode',
  'mts_pearl_dock_pos_v1',
  'mts_kb_team_layer_v1',
  'mts_kb_personal_layer_v1',
  'mts_mnp_competitor_panel_side_v1',
  'mts_mnp_competitor_operators_v2',
  'mts_mnp_competitor_ui_v2',
];

export function savePersonalSettingsSnapshotForUser(login: string): void {
  if (!login || typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_USER_PREFS_PREFIX}${login.trim().toLowerCase()}`;
    const snapshot: Record<string, string> = {};
    for (const storageKey of TRACKED_PERSONAL_STORAGE_KEYS) {
      const val = localStorage.getItem(storageKey);
      if (val !== null) {
        snapshot[storageKey] = val;
      }
    }
    localStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

export function restorePersonalSettingsSnapshotForUser(login: string): boolean {
  if (!login || typeof window === 'undefined') return false;
  try {
    const key = `${STORAGE_USER_PREFS_PREFIX}${login.trim().toLowerCase()}`;
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const snapshot = JSON.parse(raw) as Record<string, string>;
    if (!snapshot || typeof snapshot !== 'object') return false;
    for (const [storageKey, val] of Object.entries(snapshot)) {
      if (typeof val === 'string') {
        localStorage.setItem(storageKey, val);
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function loadAccounts(): SupervisorAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_ACCOUNTS_LIST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return migrateOrgAccountsHierarchy(parsed as SupervisorAccount[]);
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveAccounts(accounts: SupervisorAccount[]) {
  try {
    localStorage.setItem(STORAGE_ACCOUNTS_LIST_KEY, JSON.stringify(accounts));
  } catch {
    // ignore
  }
}

export function loadActiveAccountSession(): SupervisorAccount | null {
  try {
    const raw = localStorage.getItem(STORAGE_ACTIVE_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.login === 'string') {
        return normalizeOrgAccountRecord(parsed as SupervisorAccount);
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveActiveAccountSession(account: SupervisorAccount | null) {
  try {
    if (account) {
      localStorage.setItem(STORAGE_ACTIVE_SESSION_KEY, JSON.stringify(account));
    } else {
      localStorage.removeItem(STORAGE_ACTIVE_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function syncAccountToUrmConfig(account: SupervisorAccount) {
  const displayName = (account.fullName || account.login).trim();
  const currentCfg = loadUrmSyncConfig();
  const resolvedRole = resolveAccountRole(account);
  const resolvedSupervisor = isSupervisorRole(resolvedRole);
  saveUrmSyncConfig({
    ...currentCfg,
    enabled: true,
    operatorId: account.login.trim(),
    operatorName: displayName,
    groupLeaderName: (account.groupLeaderName || '').trim(),
    vsLogin: resolvedRole === 'expert' ? account.vsLogin?.trim() || undefined : undefined,
    rgLogin: resolvedRole !== 'rg' ? account.rgLogin?.trim() || undefined : undefined,
    isSupervisorReader: resolvedSupervisor,
  });
  saveSenderNameToStorage(displayName);
  savePersonalSettingsSnapshotForUser(account.login);
}

export const SupervisorAccessModal: React.FC<SupervisorAccessModalProps> = ({
  isOpen,
  onClose,
  activeSession,
  isSupervisorReader: isSupervisorReaderProp,
  onLoginSuccess,
  onLogout,
  requireAuth = false,
  onSecretDevCode,
}) => {
  const [accounts, setAccounts] = useState<SupervisorAccount[]>(() => loadAccounts());
  const [activeTab, setActiveTab] = useState<ModalTab>(() =>
    activeSession ? 'profile' : 'login'
  );

  // Текущий системный Windows-логин ПК, если он определён и не является шаблонным
  const [detectedWindowsLogin, setDetectedWindowsLogin] = useState<string>('');
  const isManualUserSwitchRef = useRef(false);

  // Вход
  const [loginInput, setLoginInput] = useState('');

  // Регистрация без пароля (только логин + Фамилия и Имя)
  const [regFullName, setRegFullName] = useState('');
  const [regLogin, setRegLogin] = useState('');

  // Скрытое раскрытие поля кода руководителя в профиле по тройному клику на бейдж роли
  const [isSupervisorCodeExpanded, setIsSupervisorCodeExpanded] = useState(false);
  const [profileSupervisorCode, setProfileSupervisorCode] = useState('');
  const roleBadgeClickCountRef = useRef<number>(0);
  const roleBadgeClickTimerRef = useRef<number | null>(null);

  // Управление командой (только для ВС / РГ)
  const [teamSearchQuery, setTeamSearchQuery] = useState('');
  const [isRefreshingTeam, setIsRefreshingTeam] = useState(false);
  const [teamSyncStatus, setTeamSyncStatus] = useState<string | null>(null);
  const [teamRoleWarning, setTeamRoleWarning] = useState<string | null>(null);
  const [pendingSelfDemotion, setPendingSelfDemotion] = useState<{
    targetLogin: string;
    updates: {
      role?: UrmUserRole;
      vsLogin?: string;
      rgLogin?: string;
    };
  } | null>(null);

  // Сетевая папка обмена (УРМ) — только для руководителя или при раскрытом блоке активации
  const [networkFolderPath, setNetworkFolderPath] = useState<string>(
    () => loadUrmSyncConfig().networkFolderPath
  );
  const [connectedFolderName, setConnectedFolderName] = useState<string>('');
  const [copiedFolderPath, setCopiedFolderPath] = useState<boolean>(false);
  const [isCheckingFolder, setIsCheckingFolder] = useState<boolean>(false);
  const [folderFeedback, setFolderFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [urmSupervisorFlag, setUrmSupervisorFlag] = useState<boolean>(
    () => loadUrmSyncConfig().isSupervisorReader === true
  );

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [isLocalBridgeAvailable, setIsLocalBridgeAvailable] = useState(false);
  const [isConnectingFolderOnLogin, setIsConnectingFolderOnLogin] = useState(false);

  const isCurrentUserSupervisor = useMemo(() => {
    if (isSupervisorReaderProp !== undefined) {
      return isSupervisorReaderProp;
    }
    if (activeSession) {
      return isSupervisorRole(resolveAccountRole(activeSession));
    }
    return urmSupervisorFlag;
  }, [isSupervisorReaderProp, activeSession, accounts, urmSupervisorFlag]);
  const prevSupervisorRef = useRef<boolean>(isCurrentUserSupervisor);

  const isWindowsLoginRegistered = useMemo(() => {
    const winLower = detectedWindowsLogin.trim().toLowerCase();
    if (!winLower) return false;
    return accounts.some(
      (acc) =>
        acc.login.trim().toLowerCase() === winLower ||
        (acc.windowsLogin || '').trim().toLowerCase() === winLower
    );
  }, [accounts, detectedWindowsLogin]);

  const lockRegLoginToWindows = Boolean(detectedWindowsLogin && !isWindowsLoginRegistered);

  const expertSupervisorOptions = useMemo(() => {
    const vsList = accounts
      .filter((acc) => resolveAccountRole(acc) === 'vs')
      .sort((a, b) => (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru'));
    const rgList = accounts
      .filter((acc) => resolveAccountRole(acc) === 'rg')
      .sort((a, b) => (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru'));
    return [
      { value: '', label: 'Не назначен' },
      ...vsList.map((acc) => ({
        value: `vs:${acc.login.trim()}`,
        label: `ВС: ${formatPersonFullName(acc.fullName || acc.login) || acc.login}`,
      })),
      ...rgList.map((acc) => ({
        value: `rg:${acc.login.trim()}`,
        label: `РГ: ${formatPersonFullName(acc.fullName || acc.login) || acc.login}`,
      })),
    ];
  }, [accounts]);

  const rgDropdownOptions = useMemo(() => {
    const list = accounts
      .filter((acc) => resolveAccountRole(acc) === 'rg')
      .sort((a, b) => (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru'));
    return [
      { value: '', label: 'РГ не назначен' },
      ...list.map((acc) => ({
        value: acc.login.trim(),
        label: `РГ: ${formatPersonFullName(acc.fullName || acc.login) || acc.login}`,
      })),
    ];
  }, [accounts]);

  useEffect(() => {
    let active = true;
    if (isOpen) {
      isManualUserSwitchRef.current = false;
      setErrorMsg(null);
      setSuccessMsg(null);
      setIsSubmittingAuth(false);
      setTeamSyncStatus(null);
      setTeamRoleWarning(null);
      setPendingSelfDemotion(null);
      setIsSupervisorCodeExpanded(false);
      setProfileSupervisorCode('');
      roleBadgeClickCountRef.current = 0;
      if (roleBadgeClickTimerRef.current) {
        window.clearTimeout(roleBadgeClickTimerRef.current);
        roleBadgeClickTimerRef.current = null;
      }
      setFolderFeedback(null);
      setNetworkFolderPath(loadUrmSyncConfig().networkFolderPath);
      getDirectoryHandleFromIdb().then((handle) => {
        if (active) {
          setConnectedFolderName(handle?.name || '');
        }
      });
      const loaded = loadAccounts();
      setAccounts(loaded);
      setActiveTab(activeSession ? 'profile' : 'login');

      const applyDetectedWindowsUser = (osUser: string, currentList: SupervisorAccount[]) => {
        if (!active || !osUser) return;
        setDetectedWindowsLogin(osUser);
        const osLower = osUser.trim().toLowerCase();
        const exists = currentList.some(
          (acc) =>
            acc.login.trim().toLowerCase() === osLower ||
            (acc.windowsLogin || '').trim().toLowerCase() === osLower
        );
        if (!activeSession && !isManualUserSwitchRef.current) {
          if (exists) {
            setActiveTab('login');
            setLoginInput((prev) => prev || osUser);
          } else {
            setRegLogin(osUser);
            setActiveTab('register');
          }
        }
      };

      (async () => {
        const initRes = await ensureDefaultUrmPathAndInitialSync().catch(() => ({
          bridgeAvailable: false,
          hasFolderHandle: false,
        }));
        if (!active) return;
        setIsLocalBridgeAvailable(initRes.bridgeAvailable);
        setNetworkFolderPath(loadUrmSyncConfig().networkFolderPath);
        const handle = await getDirectoryHandleFromIdb().catch(() => null);
        if (active) {
          setConnectedFolderName(handle?.name || '');
        }
        const refreshed = loadAccounts();
        setAccounts(refreshed);
        const osUser = await detectOsUsername().catch(() => '');
        if (active && osUser) {
          applyDetectedWindowsUser(osUser, refreshed);
        }
      })();
    }
    const handleOrgSync = () => {
      if (active) {
        setAccounts(loadAccounts());
        setUrmSupervisorFlag(loadUrmSyncConfig().isSupervisorReader === true);
      }
    };
    const handleSyncConfigChange = () => {
      if (active) {
        const cfg = loadUrmSyncConfig();
        setNetworkFolderPath(cfg.networkFolderPath);
        setUrmSupervisorFlag(cfg.isSupervisorReader === true);
      }
    };
    window.addEventListener('mts-org-config-updated', handleOrgSync);
    window.addEventListener('mts-urm-sync-config-changed', handleSyncConfigChange);
    window.addEventListener('storage', handleOrgSync);
    return () => {
      active = false;
      if (roleBadgeClickTimerRef.current) {
        window.clearTimeout(roleBadgeClickTimerRef.current);
        roleBadgeClickTimerRef.current = null;
      }
      window.removeEventListener('mts-org-config-updated', handleOrgSync);
      window.removeEventListener('mts-urm-sync-config-changed', handleSyncConfigChange);
      window.removeEventListener('storage', handleOrgSync);
    };
  }, [isOpen, activeSession?.login]);

  // Мгновенная реакция при повышении или понижении роли (в том числе по сети через stat_org_config_v1.mtsstat)
  useEffect(() => {
    const wasSupervisor = prevSupervisorRef.current;
    prevSupervisorRef.current = isCurrentUserSupervisor;

    if (!isCurrentUserSupervisor) {
      if (activeTab === 'team_roles') {
        setActiveTab(activeSession ? 'profile' : 'login');
      }
      if (wasSupervisor) {
        setIsSupervisorCodeExpanded(false);
        setProfileSupervisorCode('');
        setTeamSearchQuery('');
        setTeamSyncStatus(null);
        setTeamRoleWarning(null);
        setPendingSelfDemotion(null);
        setFolderFeedback(null);
      }
    } else if (!wasSupervisor && isCurrentUserSupervisor) {
      setIsSupervisorCodeExpanded(false);
      setProfileSupervisorCode('');
      setAccounts(loadAccounts());
      if (isOpen) {
        getDirectoryHandleFromIdb().then((handle) => {
          if (handle?.name) {
            setConnectedFolderName(handle.name);
          }
        });
      }
    }
  }, [isCurrentUserSupervisor, activeTab, activeSession, isOpen]);

  if (!isOpen && !requireAuth) return null;

  const completeLoginSession = (
    matched: SupervisorAccount,
    shouldPublishWindowsBinding = false
  ) => {
    const resolvedRole = resolveAccountRole(matched);
    const matchesDetectedWin =
      Boolean(detectedWindowsLogin) &&
      (matched.login.trim().toLowerCase() === detectedWindowsLogin.toLowerCase() ||
        (matched.windowsLogin || '').trim().toLowerCase() ===
          detectedWindowsLogin.toLowerCase());

    const enriched: SupervisorAccount = {
      ...matched,
      role: resolvedRole,
      isSupervisorReader: isSupervisorRole(resolvedRole),
      windowsLogin: matchesDetectedWin
        ? detectedWindowsLogin
        : matched.windowsLogin,
    };

    if (matchesDetectedWin && !matched.windowsLogin) {
      const currentList = loadAccounts();
      const updatedList = currentList.map((acc) =>
        acc.login.trim().toLowerCase() === enriched.login.trim().toLowerCase()
          ? { ...acc, windowsLogin: detectedWindowsLogin }
          : acc
      );
      setAccounts(updatedList);
      saveAccounts(updatedList);
      shouldPublishWindowsBinding = true;
    }

    restorePersonalSettingsSnapshotForUser(enriched.login);
    saveActiveAccountSession(enriched);
    syncAccountToUrmConfig(enriched);
    onLoginSuccess(enriched);
    if (shouldPublishWindowsBinding) {
      publishOrgConfigToNetworkFolder(enriched.fullName || enriched.login).catch(() => {});
    }
    setLoginInput('');
    onClose();
  };

  const handleActivateSupervisorInProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!verifySupervisorAccessCode(profileSupervisorCode)) {
      setErrorMsg('Неверный код доступа руководителя');
      return;
    }

    const cfg = loadUrmSyncConfig();
    const targetLogin = (activeSession?.login || cfg.operatorId || '').trim();
    if (!targetLogin) {
      setErrorMsg('Сначала войдите в профиль или зарегистрируйтесь');
      return;
    }

    const currentList = loadAccounts();
    const lowerLogin = targetLogin.toLowerCase();
    const existing = currentList.find((a) => a.login.trim().toLowerCase() === lowerLogin);
    const updatedAccount: SupervisorAccount = {
      ...(existing || activeSession || { login: targetLogin, password: '' }),
      login: existing?.login || activeSession?.login || targetLogin,
      fullName: existing?.fullName || activeSession?.fullName || cfg.operatorName || targetLogin,
      groupLeaderName:
        existing?.groupLeaderName || activeSession?.groupLeaderName || cfg.groupLeaderName,
      windowsLogin: existing?.windowsLogin || activeSession?.windowsLogin,
      role: 'rg',
      isSupervisorReader: true,
    };

    const nextList = existing
      ? currentList.map((a) =>
          a.login.trim().toLowerCase() === lowerLogin ? updatedAccount : a
        )
      : [...currentList, updatedAccount];

    setAccounts(nextList);
    saveAccounts(nextList);
    saveActiveAccountSession(updatedAccount);
    syncAccountToUrmConfig(updatedAccount);
    onLoginSuccess(updatedAccount);
    setProfileSupervisorCode('');
    setIsSupervisorCodeExpanded(false);

    await publishOrgConfigToNetworkFolder(
      updatedAccount.fullName || updatedAccount.login
    );
    setSuccessMsg('Доступ руководителя включён');
  };

  const handleUpdateEmployeeRoleOrSubgroup = async (
    targetLogin: string,
    updates: {
      role?: UrmUserRole;
      vsLogin?: string;
      rgLogin?: string;
    },
    options?: {
      skipSelfDemotionConfirm?: boolean;
    }
  ) => {
    if (!isCurrentUserSupervisor) return;
    const lowerTarget = targetLogin.trim().toLowerCase();
    const currentList = loadAccounts();
    const targetAccount = currentList.find(
      (acc) => acc.login.trim().toLowerCase() === lowerTarget
    );
    if (!targetAccount) return;

    const currentTargetRole = resolveAccountRole(targetAccount);
    const nextTargetRole = updates.role ?? currentTargetRole;

    if (isSupervisorRole(currentTargetRole) && nextTargetRole === 'expert') {
      const remainingSupervisorsCount = currentList.filter(
        (acc) =>
          acc.login.trim().toLowerCase() !== lowerTarget &&
          isSupervisorRole(resolveAccountRole(acc))
      ).length;

      if (remainingSupervisorsCount === 0) {
        setTeamRoleWarning(
          'Нельзя снять права с единственного руководителя в группе. Сначала назначьте другого РГ или ВС'
        );
        return;
      }

      const isSelfDemotion =
        Boolean(activeSession) &&
        activeSession!.login.trim().toLowerCase() === lowerTarget;
      if (isSelfDemotion && !options?.skipSelfDemotionConfirm) {
        setTeamRoleWarning(null);
        setPendingSelfDemotion({ targetLogin, updates });
        return;
      }
    }

    setTeamRoleWarning(null);

    const rawNextList = currentList.map((acc) => {
      if (acc.login.trim().toLowerCase() !== lowerTarget) return acc;
      const prevRole = resolveAccountRole(acc);
      const nextRole = updates.role ?? prevRole;

      if (nextRole === 'rg') {
        return {
          ...acc,
          role: 'rg' as UrmUserRole,
          isSupervisorReader: true,
          vsLogin: undefined,
          rgLogin: undefined,
          groupLeaderName: undefined,
        };
      }

      if (nextRole === 'vs') {
        let nextRgLogin =
          updates.rgLogin !== undefined
            ? updates.rgLogin.trim() || undefined
            : prevRole === 'vs'
            ? acc.rgLogin
            : acc.rgLogin;
        if (nextRgLogin && nextRgLogin.toLowerCase() === lowerTarget) {
          nextRgLogin = undefined;
        }
        const rgAcc = nextRgLogin
          ? currentList.find((a) => a.login.trim().toLowerCase() === nextRgLogin!.toLowerCase())
          : undefined;
        return {
          ...acc,
          role: 'vs' as UrmUserRole,
          isSupervisorReader: true,
          vsLogin: undefined,
          rgLogin: nextRgLogin,
          groupLeaderName: rgAcc
            ? (rgAcc.fullName || rgAcc.login).trim()
            : nextRgLogin
            ? nextRgLogin
            : undefined,
        };
      }

      // nextRole === 'expert'
      let nextVsLogin =
        updates.vsLogin !== undefined
          ? updates.vsLogin.trim() || undefined
          : prevRole === 'expert'
          ? acc.vsLogin
          : undefined;
      let nextRgLogin =
        updates.rgLogin !== undefined
          ? updates.rgLogin.trim() || undefined
          : prevRole === 'expert' && !nextVsLogin
          ? acc.rgLogin
          : undefined;

      if (nextVsLogin?.startsWith('rg:')) {
        nextRgLogin = nextVsLogin.slice(3).trim() || undefined;
        nextVsLogin = undefined;
      } else if (nextVsLogin?.startsWith('vs:')) {
        nextVsLogin = nextVsLogin.slice(3).trim() || undefined;
        nextRgLogin = undefined;
      }

      if (nextRgLogin?.startsWith('rg:')) {
        nextRgLogin = nextRgLogin.slice(3).trim() || undefined;
      }

      if (nextVsLogin && nextVsLogin.toLowerCase() === lowerTarget) {
        nextVsLogin = undefined;
      }
      if (nextRgLogin && nextRgLogin.toLowerCase() === lowerTarget) {
        nextRgLogin = undefined;
      }

      if (nextVsLogin) {
        nextRgLogin = undefined;
      }

      const vsAcc = nextVsLogin
        ? currentList.find((a) => a.login.trim().toLowerCase() === nextVsLogin!.toLowerCase())
        : undefined;
      const rgAcc =
        !nextVsLogin && nextRgLogin
          ? currentList.find((a) => a.login.trim().toLowerCase() === nextRgLogin!.toLowerCase())
          : undefined;

      return {
        ...acc,
        role: 'expert' as UrmUserRole,
        isSupervisorReader: false,
        vsLogin: nextVsLogin,
        rgLogin: nextVsLogin ? undefined : nextRgLogin,
        groupLeaderName: vsAcc
          ? (vsAcc.fullName || vsAcc.login).trim()
          : rgAcc
          ? (rgAcc.fullName || rgAcc.login).trim()
          : undefined,
      };
    });

    const migratedList = migrateOrgAccountsHierarchy(rawNextList);
    const updatedTarget = migratedList.find(
      (a) => a.login.trim().toLowerCase() === lowerTarget
    );
    if (!updatedTarget) return;

    setAccounts(migratedList);
    saveAccounts(migratedList);
    window.dispatchEvent(new CustomEvent('mts-org-config-updated'));

    if (activeSession) {
      const currentSessionMatch = migratedList.find(
        (a) => a.login.trim().toLowerCase() === activeSession.login.trim().toLowerCase()
      );
      if (currentSessionMatch) {
        saveActiveAccountSession(currentSessionMatch);
        syncAccountToUrmConfig(currentSessionMatch);
        onLoginSuccess(currentSessionMatch);
        if (
          activeSession.login.trim().toLowerCase() === lowerTarget &&
          !isSupervisorRole(resolveAccountRole(currentSessionMatch))
        ) {
          setActiveTab('profile');
        }
      }
    }

    setTeamSyncStatus('Сохранение в сетевую папку...');
    const author = activeSession?.fullName || activeSession?.login || 'Руководитель';
    const res = await publishOrgConfigToNetworkFolder(author);
    setTeamSyncStatus(
      res.ok
        ? 'Изменения сохранены в общей сетевой папке'
        : res.error || 'Сохранено локально'
    );
  };

  const handleRefreshTeamFromNetwork = async () => {
    setIsRefreshingTeam(true);
    setTeamSyncStatus(null);
    setTeamRoleWarning(null);
    try {
      const res = await pullOrgConfigFromNetworkFolder({ forceRead: true });
      setAccounts(loadAccounts());
      setTeamSyncStatus(
        res.ok ? 'Список сотрудников обновлён из сети' : res.error || 'Сетевая папка не подключена'
      );
    } finally {
      setIsRefreshingTeam(false);
    }
  };

  const checkAndTriggerDevCode = (val: string): boolean => {
    const digits = val.replace(/\D/g, '');
    if (digits === '79293664010' || (digits.length >= 10 && digits.endsWith('9293664010'))) {
      if (onSecretDevCode) {
        onSecretDevCode();
        setLoginInput('');
        return true;
      }
    }
    return false;
  };

  const handleConnectFolderFromLogin = async () => {
    if (isConnectingFolderOnLogin) return;
    setIsConnectingFolderOnLogin(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await pickAndConnectUrmFolder(LOCAL_TEST_URM_NETWORK_PATH);
      if (res.ok) {
        const folderName = res.folderName || 'MTS_Test_Net';
        setConnectedFolderName(folderName);
        await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => {});
        setAccounts(loadAccounts());
        setSuccessMsg(`Папка «${folderName}» подключена — введите рабочий логин`);
      } else if (res.error) {
        setErrorMsg(res.error);
      }
    } finally {
      setIsConnectingFolderOnLogin(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingAuth) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedLogin = loginInput.trim();
    if (checkAndTriggerDevCode(trimmedLogin)) {
      return;
    }

    if (!trimmedLogin) {
      setErrorMsg('Введите ваш рабочий логин');
      return;
    }

    setIsSubmittingAuth(true);
    try {
      const matchedAccount = await findOrRestoreEmployeeAccountFromNetwork(trimmedLogin);
      const refreshedAccounts = loadAccounts();
      setAccounts(refreshedAccounts);

      if (!matchedAccount) {
        setErrorMsg('Профиль с таким логином не найден. Зарегистрируйтесь по логину и имени.');
        return;
      }

      completeLoginSession(matchedAccount);
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingAuth) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const trimmedFullName = regFullName.trim();
    const effectiveLogin = (lockRegLoginToWindows ? detectedWindowsLogin : regLogin).trim();

    if (!effectiveLogin) {
      setErrorMsg('Введите рабочий логин');
      return;
    }

    if (!trimmedFullName) {
      setErrorMsg('Введите Фамилию и Имя');
      return;
    }

    setIsSubmittingAuth(true);
    try {
      const existingInNetwork = await findOrRestoreEmployeeAccountFromNetwork(effectiveLogin);
      const currentAccounts = loadAccounts();
      setAccounts(currentAccounts);

      const lowerLogin = effectiveLogin.toLowerCase();
      const existingAccount =
        existingInNetwork ||
        currentAccounts.find(
          (a) =>
            a.login.trim().toLowerCase() === lowerLogin ||
            (a.windowsLogin || '').trim().toLowerCase() === lowerLogin
        );

      if (existingAccount) {
        setErrorMsg('Профиль с таким логином уже существует — выполните вход во вкладке «Вход».');
        return;
      }

      const newAccount: SupervisorAccount = {
        login: effectiveLogin,
        password: '',
        fullName: trimmedFullName,
        createdAt: Date.now(),
        isSupervisorReader: false,
        role: 'expert',
        windowsLogin: lockRegLoginToWindows ? detectedWindowsLogin : undefined,
      };

      const nextAccounts = [...currentAccounts, newAccount];
      setAccounts(nextAccounts);
      saveAccounts(nextAccounts);
      savePersonalSettingsSnapshotForUser(newAccount.login);

      setRegFullName('');
      setRegLogin('');
      completeLoginSession(newAccount, true);
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleSwitchUser = () => {
    isManualUserSwitchRef.current = true;
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSupervisorCodeExpanded(false);
    setProfileSupervisorCode('');
    setLoginInput('');
    onLogout();
    setActiveTab('login');
  };

  return (
    <div
      className={`fixed inset-0 ${
        requireAuth ? 'z-100 bg-[#F4F5F7]' : 'z-50 bg-black/45 backdrop-blur-[2px]'
      } flex items-center justify-center p-4 animate-in fade-in duration-150 font-mts-compact`}
    >
      <div
        className={`relative w-full ${
          activeTab === 'team_roles' ? 'max-w-[680px]' : 'max-w-[440px]'
        } max-h-[90vh] bg-white rounded-[28px] border border-[#EBECEF] shadow-2xl flex flex-col overflow-hidden transition-[max-width] duration-200`}
      >
        {/* Шапка окна */}
        <div className="px-6 pt-5 pb-4 border-b border-[#F2F3F7] flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-lg font-black text-[#1D2023] font-mts-extended leading-tight">
              {activeTab === 'team_roles' ? 'Сотрудники и роли' : 'Профиль'}
            </h2>
          </div>

          {!requireAuth && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть окно профиля"
              className="w-9 h-9 rounded-full bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4 stroke-[1.75]" />
            </button>
          )}
        </div>

        {/* Верхняя навигация вкладок: только для руководителей (РГ / ВС) */}
        {activeSession &&
          isCurrentUserSupervisor &&
          (activeTab === 'profile' || activeTab === 'team_roles') && (
            <div className="px-6 pt-4 shrink-0">
              <div className="bg-[#F2F3F7] p-1.5 rounded-2xl grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('profile');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === 'profile'
                      ? 'bg-white text-[#1D2023] shadow-2xs'
                      : 'text-[#626C77] hover:text-[#1D2023]'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Мой профиль</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('team_roles');
                    setErrorMsg(null);
                    setSuccessMsg(null);
                    handleRefreshTeamFromNetwork();
                  }}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === 'team_roles'
                      ? 'bg-white text-[#1D2023] shadow-2xs'
                      : 'text-[#626C77] hover:text-[#1D2023]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Сотрудники и роли</span>
                </button>
              </div>
            </div>
          )}

        {/* Переключатель Вход / Регистрация (когда пользователь не авторизован) */}
        {(activeTab === 'login' || activeTab === 'register') && (
          <div className="px-6 pt-5 shrink-0">
            <div className="bg-[#F2F3F7] p-1.5 rounded-2xl grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('login');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'login'
                    ? 'bg-white text-[#1D2023] shadow-2xs'
                    : 'text-[#626C77] hover:text-[#1D2023]'
                }`}
              >
                Вход
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('register');
                  if (lockRegLoginToWindows) {
                    setRegLogin(detectedWindowsLogin);
                  }
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === 'register'
                    ? 'bg-white text-[#1D2023] shadow-2xs'
                    : 'text-[#626C77] hover:text-[#1D2023]'
                }`}
              >
                Регистрация
              </button>
            </div>
          </div>
        )}

        {/* 0. КАРТОЧКА ПРОФИЛЯ */}
        {activeTab === 'profile' && activeSession && (
          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="p-4 rounded-2xl bg-[#F8F9FB] border border-[#EBECEF] space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-[#1D2023] leading-snug break-words">
                    {activeSession.fullName || activeSession.login}
                  </div>
                  <div className="text-xs text-[#626C77] mt-1">
                    Логин: <span className="font-semibold text-[#1D2023]">{activeSession.login}</span>
                  </div>
                </div>
                <span
                  onClick={() => {
                    if (isCurrentUserSupervisor) return;
                    roleBadgeClickCountRef.current += 1;
                    if (roleBadgeClickTimerRef.current) {
                      window.clearTimeout(roleBadgeClickTimerRef.current);
                    }
                    if (roleBadgeClickCountRef.current >= 3) {
                      roleBadgeClickCountRef.current = 0;
                      roleBadgeClickTimerRef.current = null;
                      setIsSupervisorCodeExpanded((prev) => !prev);
                      setErrorMsg(null);
                      return;
                    }
                    roleBadgeClickTimerRef.current = window.setTimeout(() => {
                      roleBadgeClickCountRef.current = 0;
                      roleBadgeClickTimerRef.current = null;
                    }, 700);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 whitespace-nowrap select-none ${
                    isCurrentUserSupervisor
                      ? 'bg-[#1D2023] text-white'
                      : 'bg-[#EBECEF] text-[#1D2023]'
                  }`}
                >
                  {getRoleDisplayLabel(resolveAccountRole(activeSession))}
                </span>
              </div>

              {(() => {
                const liveSessionAccount =
                  accounts.find(
                    (a) =>
                      a.login.trim().toLowerCase() === activeSession.login.trim().toLowerCase()
                  ) || activeSession;
                const profileCaption = getProfileSupervisorCaption(liveSessionAccount, accounts);
                if (!profileCaption) return null;
                return (
                  <div className="pt-2 border-t border-[#EBECEF] text-xs text-[#626C77]">
                    {profileCaption.label}:{' '}
                    <span
                      className={
                        profileCaption.isAssigned
                          ? 'font-semibold text-[#1D2023]'
                          : 'font-medium text-[#8C95A0]'
                      }
                    >
                      {profileCaption.value}
                    </span>
                  </div>
                );
              })()}
            </div>

            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-[#E30613]">
                {errorMsg}
              </div>
            )}

            {successMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                {successMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleSwitchUser}
              className="w-full h-11 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer"
            >
              Сменить пользователя
            </button>

            {!isCurrentUserSupervisor && isSupervisorCodeExpanded && (
              <form
                onSubmit={handleActivateSupervisorInProfile}
                className="flex items-center gap-2 pt-1"
              >
                <input
                  type="password"
                  value={profileSupervisorCode}
                  onChange={(e) => setProfileSupervisorCode(e.target.value)}
                  placeholder="Введите код доступа"
                  autoFocus
                  className="flex-1 h-10 px-3.5 rounded-xl bg-[#F8F9FB] focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-xs font-semibold text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-xl bg-[#1D2023] hover:bg-[#2F3338] text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
                >
                  Активировать
                </button>
              </form>
            )}

            {isCurrentUserSupervisor && (
              <div className="p-3.5 rounded-2xl bg-[#F8F9FB] border border-[#EBECEF] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1D2023]">
                    <FolderOpen className="w-3.5 h-3.5 text-[#626C77] shrink-0" />
                    <span>Сетевая папка обмена (УРМ)</span>
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                      connectedFolderName || (hasNativeUrmIpcBridge() && networkFolderPath.trim())
                        ? 'bg-[#DCFCE7] text-[#166534]'
                        : 'bg-[#F1F5F9] text-[#475569]'
                    }`}
                  >
                    {connectedFolderName
                      ? `Подключена · ${connectedFolderName}`
                      : hasNativeUrmIpcBridge() && networkFolderPath.trim()
                      ? 'УРМ подключена'
                      : 'Не подключена'}
                  </span>
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={networkFolderPath}
                    onChange={(e) => {
                      const nextPath = e.target.value;
                      setNetworkFolderPath(nextPath);
                      const cfg = loadUrmSyncConfig();
                      saveUrmSyncConfig({ ...cfg, networkFolderPath: nextPath });
                      if (folderFeedback) setFolderFeedback(null);
                    }}
                    placeholder="\\msk.mts.ru\MSK\User\Folders\Homes\...\MSK_Stats"
                    className="w-full h-9 pl-3 pr-9 rounded-xl bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-[11px] font-semibold text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!networkFolderPath.trim()) return;
                      navigator.clipboard?.writeText(networkFolderPath.trim());
                      setCopiedFolderPath(true);
                      window.setTimeout(() => setCopiedFolderPath(false), 1600);
                    }}
                    title={copiedFolderPath ? 'Скопировано' : 'Скопировать путь'}
                    aria-label={copiedFolderPath ? 'Скопировано' : 'Скопировать путь'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-lg bg-[#F4F5F7] hover:bg-[#E4E7EC] text-[#626C77] hover:text-[#1D2023] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    {copiedFolderPath ? (
                      <Check className="w-3 h-3 text-[#109E59]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      setFolderFeedback(null);
                      const res = await pickAndConnectUrmFolder(networkFolderPath);
                      if (res.ok) {
                        const folderName = res.folderName || 'MSK_Stats';
                        setConnectedFolderName(folderName);
                        const cfg = loadUrmSyncConfig();
                        saveUrmSyncConfig({
                          ...cfg,
                          networkFolderPath: networkFolderPath.trim(),
                          enabled: true,
                        });
                        setFolderFeedback({
                          ok: true,
                          text: `Папка «${folderName}» подключена`,
                        });
                        await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => {});
                        setAccounts(loadAccounts());
                      } else if (res.error) {
                        setFolderFeedback({ ok: false, text: res.error });
                      }
                    }}
                    className="h-9 px-3 rounded-xl bg-[#1D2023] hover:bg-[#2F343A] text-white text-xs font-bold flex items-center justify-center transition-colors cursor-pointer"
                  >
                    Подключить
                  </button>

                  <button
                    type="button"
                    disabled={isCheckingFolder}
                    onClick={async () => {
                      setIsCheckingFolder(true);
                      setFolderFeedback(null);
                      try {
                        const cfg = loadUrmSyncConfig();
                        const nextCfg = {
                          ...cfg,
                          networkFolderPath: networkFolderPath.trim(),
                        };
                        saveUrmSyncConfig(nextCfg);
                        const res = await fetchAllDepartmentStatsFromUrmFolder(nextCfg);
                        const handle = await getDirectoryHandleFromIdb();
                        if (handle?.name) {
                          setConnectedFolderName(handle.name);
                        }
                        if (res.ok) {
                          await pullOrgConfigFromNetworkFolder({ forceRead: true }).catch(() => {});
                          setAccounts(loadAccounts());
                          setFolderFeedback({
                            ok: true,
                            text:
                              res.packages.length > 0
                                ? `Папка доступна · файлов: ${res.packages.length}`
                                : 'Папка доступна и готова к обмену',
                          });
                        } else {
                          setFolderFeedback({
                            ok: false,
                            text: res.error || 'Сетевая папка не подключена или недоступна',
                          });
                        }
                      } finally {
                        setIsCheckingFolder(false);
                      }
                    }}
                    className="h-9 px-3 rounded-xl bg-white hover:bg-[#F2F3F7] border border-[#E4E7EC] text-[#1D2023] text-xs font-bold flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {isCheckingFolder ? 'Проверка...' : 'Проверить'}
                  </button>
                </div>

                {folderFeedback && (
                  <div
                    className={`px-3 py-2 rounded-xl text-[11px] font-semibold border ${
                      folderFeedback.ok
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border-rose-200 text-[#E30613]'
                    }`}
                  >
                    {folderFeedback.text}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 0.5. ВКЛАДКА «СОТРУДНИКИ И РОЛИ» (только для ВС / РГ) */}
        {activeTab === 'team_roles' && isCurrentUserSupervisor && (
          <div className="p-6 space-y-3.5 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={teamSearchQuery}
                onChange={(e) => setTeamSearchQuery(e.target.value)}
                placeholder="Поиск по ФИО, логину или подгруппе..."
                className="flex-1 min-w-[200px] h-9 px-3.5 rounded-xl bg-[#F2F3F7] focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:outline-none text-xs font-semibold text-[#1D2023] placeholder:text-[#8C95A0]"
              />
              <button
                type="button"
                disabled={isRefreshingTeam}
                onClick={handleRefreshTeamFromNetwork}
                className="h-9 px-3.5 rounded-xl bg-[#F2F3F7] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingTeam ? 'animate-spin' : ''}`} />
                <span>Обновить</span>
              </button>
            </div>

            {teamRoleWarning && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{teamRoleWarning}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setTeamRoleWarning(null)}
                  aria-label="Скрыть предупреждение"
                  className="text-amber-700 hover:text-amber-900 shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {teamSyncStatus && (
              <div className="px-3 py-2 rounded-xl bg-[#F8F9FB] border border-[#EBECEF] text-[11px] font-semibold text-[#626C77]">
                {teamSyncStatus}
              </div>
            )}

            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1 pb-14">
              {accounts
                .filter((acc) => {
                  const q = teamSearchQuery.trim().toLowerCase();
                  if (!q) return true;
                  const cap = getProfileSupervisorCaption(acc, accounts);
                  return (
                    (acc.fullName || '').toLowerCase().includes(q) ||
                    acc.login.toLowerCase().includes(q) ||
                    (acc.windowsLogin || '').toLowerCase().includes(q) ||
                    (acc.groupLeaderName || '').toLowerCase().includes(q) ||
                    (cap?.value || '').toLowerCase().includes(q)
                  );
                })
                .sort((a, b) => {
                  const aUnassigned = isAccountUnassigned(a, accounts);
                  const bUnassigned = isAccountUnassigned(b, accounts);
                  if (aUnassigned !== bUnassigned) {
                    return aUnassigned ? -1 : 1;
                  }
                  return (a.fullName || a.login).localeCompare(b.fullName || b.login, 'ru');
                })
                .map((acc) => {
                  const currentRole = resolveAccountRole(acc);
                  const unassigned = isAccountUnassigned(acc, accounts);

                  const currentExpertValue = acc.vsLogin?.trim()
                    ? `vs:${acc.vsLogin.trim()}`
                    : acc.rgLogin?.trim()
                    ? `rg:${acc.rgLogin.trim()}`
                    : '';

                  const expertOptions = (() => {
                    if (
                      currentExpertValue &&
                      !expertSupervisorOptions.some(
                        (o) => o.value.toLowerCase() === currentExpertValue.toLowerCase()
                      )
                    ) {
                      const isRg = currentExpertValue.startsWith('rg:');
                      const key = currentExpertValue.slice(3);
                      const matchedAcc = accounts.find(
                        (a) => a.login.trim().toLowerCase() === key.toLowerCase()
                      );
                      const labelName =
                        formatPersonFullName(matchedAcc?.fullName || key) || key;
                      return [
                        ...expertSupervisorOptions,
                        {
                          value: currentExpertValue,
                          label: `${isRg ? 'РГ' : 'ВС'}: ${labelName}`,
                        },
                      ];
                    }
                    return expertSupervisorOptions;
                  })();

                  const currentVsRgValue = acc.rgLogin?.trim() || '';
                  const vsParentOptions =
                    currentVsRgValue &&
                    !rgDropdownOptions.some(
                      (o) => o.value.toLowerCase() === currentVsRgValue.toLowerCase()
                    )
                      ? [...rgDropdownOptions, { value: currentVsRgValue, label: `РГ: ${currentVsRgValue}` }]
                      : rgDropdownOptions;

                  return (
                    <div
                      key={acc.login}
                      className="p-3 rounded-2xl bg-[#F8F9FB] border border-[#EBECEF] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold text-[#1D2023] truncate">
                            {formatPersonFullName(acc.fullName || '') || acc.login}
                          </span>
                          {unassigned && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#FEF3C7] text-[#92400E] shrink-0 whitespace-nowrap">
                              Не назначен
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#626C77] truncate">
                          {acc.login}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <div className="w-[185px]">
                          {currentRole === 'rg' ? (
                            <div className="h-8 px-2.5 rounded-xl bg-[#F2F3F7] border border-[#E2E5E9] text-[11px] font-semibold text-[#626C77] flex items-center truncate">
                              Корневой уровень
                            </div>
                          ) : currentRole === 'vs' ? (
                            <MtsDropdownSelect
                              compact={true}
                              ariaLabel={`Руководитель Группы для ${acc.fullName || acc.login}`}
                              value={currentVsRgValue}
                              options={vsParentOptions}
                              onChange={(nextRgLogin) => {
                                if (nextRgLogin !== currentVsRgValue) {
                                  void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                    vsLogin: '',
                                    rgLogin: nextRgLogin,
                                  });
                                }
                              }}
                            />
                          ) : (
                            <MtsDropdownSelect
                              compact={true}
                              ariaLabel={`Руководитель для ${acc.fullName || acc.login}`}
                              value={currentExpertValue}
                              options={expertOptions}
                              onChange={(nextVal) => {
                                if (nextVal !== currentExpertValue) {
                                  if (!nextVal) {
                                    void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                      vsLogin: '',
                                      rgLogin: '',
                                    });
                                  } else if (nextVal.startsWith('rg:')) {
                                    void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                      vsLogin: '',
                                      rgLogin: nextVal.slice(3),
                                    });
                                  } else if (nextVal.startsWith('vs:')) {
                                    void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                      vsLogin: nextVal.slice(3),
                                      rgLogin: '',
                                    });
                                  } else {
                                    void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                      vsLogin: nextVal,
                                      rgLogin: '',
                                    });
                                  }
                                }
                              }}
                            />
                          )}
                        </div>

                        <div className="inline-flex bg-[#EBECEF] p-0.5 rounded-lg">
                          {(['expert', 'rg', 'vs'] as UrmUserRole[]).map((roleOption) => {
                            const isSelected = currentRole === roleOption;
                            return (
                              <button
                                key={roleOption}
                                type="button"
                                title={getRoleDisplayLabel(roleOption)}
                                onClick={() => {
                                  if (!isSelected) {
                                    void handleUpdateEmployeeRoleOrSubgroup(acc.login, {
                                      role: roleOption,
                                    });
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                  isSelected
                                    ? roleOption === 'expert'
                                      ? 'bg-white text-[#1D2023] shadow-2xs'
                                      : 'bg-[#1D2023] text-white shadow-2xs'
                                    : 'text-[#626C77] hover:text-[#1D2023]'
                                }`}
                              >
                                {getRoleShortLabel(roleOption)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}

              {accounts.length === 0 && (
                <div className="py-8 text-center text-xs text-[#626C77]">
                  В общей сетевой папке пока нет зарегистрированных профилей
                </div>
              )}
            </div>
          </div>
        )}

        {/* 1. ВКЛАДКА ВХОДА: только по рабочему логину, без пароля и ПИН-кода */}
        {activeTab === 'login' && (
          <form onSubmit={handleLoginSubmit} className="p-6 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-xs font-semibold text-[#626C77] mb-1.5">
                Рабочий логин
              </label>
              <input
                type="text"
                value={loginInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (checkAndTriggerDevCode(val)) return;
                  setLoginInput(val);
                }}
                placeholder="Например: iivanov"
                autoFocus
                className="w-full h-11 px-4 rounded-2xl bg-[#F2F3F7] focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-xs font-semibold text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all"
              />
            </div>

            {!hasNativeUrmIpcBridge() && !isLocalBridgeAvailable && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8F9FB] border border-[#EBECEF]">
                <span className="text-[11px] font-medium text-[#626C77] truncate">
                  {connectedFolderName
                    ? `Папка: ${connectedFolderName}`
                    : 'Сетевая папка не подключена'}
                </span>
                <button
                  type="button"
                  disabled={isConnectingFolderOnLogin}
                  onClick={handleConnectFolderFromLogin}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0077FF] hover:text-[#0066DD] transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>
                    {isConnectingFolderOnLogin
                      ? 'Подключение...'
                      : connectedFolderName
                      ? 'Сменить папку'
                      : 'Подключить сетевую папку'}
                  </span>
                </button>
              </div>
            )}

            {accounts.length === 0 && (
              <div className="text-[11px] text-[#626C77] bg-[#F8F9FB] px-3.5 py-2.5 rounded-xl border border-[#EBECEF]">
                Если вы входите впервые — переключитесь на вкладку{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('register')}
                  className="text-[#1D2023] font-bold hover:underline cursor-pointer"
                >
                  Регистрация
                </button>{' '}
                и укажите ваше имя.
              </div>
            )}

            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-[#E30613] space-y-1.5">
                <div>{errorMsg}</div>
                {loginInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      setRegLogin(loginInput.trim());
                      setErrorMsg(null);
                      setActiveTab('register');
                    }}
                    className="text-[11px] font-bold text-[#1D2023] underline cursor-pointer"
                  >
                    Создать профиль с этим логином
                  </button>
                )}
              </div>
            )}

            {successMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                {successMsg}
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              {!requireAuth && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 h-12 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
                >
                  ОТМЕНА
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="flex-1 h-12 rounded-full bg-[#FF0023] hover:bg-[#E30613] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wide transition-colors shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmittingAuth ? 'ПРОВЕРКА...' : 'ВОЙТИ'}
              </button>
            </div>
          </form>
        )}

        {/* 2. ВКЛАДКА РЕГИСТРАЦИИ: только логин и Фамилия Имя, без пароля */}
        {activeTab === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="p-6 space-y-3.5 overflow-y-auto">
            <div>
              <label className="block text-xs font-semibold text-[#626C77] mb-1.5">
                Рабочий логин
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={lockRegLoginToWindows ? detectedWindowsLogin : regLogin}
                  onChange={(e) => {
                    if (lockRegLoginToWindows) return;
                    setRegLogin(e.target.value);
                  }}
                  readOnly={lockRegLoginToWindows}
                  disabled={lockRegLoginToWindows}
                  placeholder="Например: iivanov"
                  autoFocus={!lockRegLoginToWindows}
                  className={`w-full h-11 px-4 rounded-2xl border text-xs font-semibold focus:outline-none transition-all ${
                    lockRegLoginToWindows
                      ? 'bg-[#F4F5F7] border-[#EBECEF] text-[#626C77] pr-10 cursor-not-allowed'
                      : 'bg-[#F2F3F7] focus:bg-white border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-[#1D2023] placeholder:text-[#8C95A0]'
                  }`}
                />
                {lockRegLoginToWindows && (
                  <Lock className="w-4 h-4 text-[#8C95A0] absolute right-3.5 top-1/2 -translate-y-1/2" />
                )}
              </div>
              {lockRegLoginToWindows && (
                <div className="mt-1 text-[11px] text-[#626C77]">
                  Логин УРМ определён автоматически и защищён от опечаток
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#626C77] mb-1.5">
                Фамилия и Имя
              </label>
              <input
                type="text"
                value={regFullName}
                onChange={(e) => setRegFullName(e.target.value)}
                placeholder="Иванов Иван"
                autoFocus={lockRegLoginToWindows}
                className="w-full h-11 px-4 rounded-2xl bg-[#F2F3F7] focus:bg-white border border-[#D5D8DD] focus:border-[#0077FF] focus:ring-1 focus:ring-[#0077FF]/30 text-xs font-semibold text-[#1D2023] placeholder:text-[#8C95A0] focus:outline-none transition-all"
              />
            </div>

            {errorMsg && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-[#E30613]">
                {errorMsg}
              </div>
            )}

            <div className="pt-2 flex items-center gap-3">
              {!requireAuth && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 h-12 rounded-full bg-[#F5F6F8] hover:bg-[#EAECEF] text-[#1D2023] text-xs font-bold uppercase tracking-wide transition-colors cursor-pointer"
                >
                  ОТМЕНА
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmittingAuth}
                className="flex-1 h-12 rounded-full bg-[#FF0023] hover:bg-[#E30613] disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wide transition-colors shadow-sm cursor-pointer disabled:cursor-not-allowed"
              >
                {isSubmittingAuth ? 'СОХРАНЕНИЕ...' : 'СОХРАНИТЬ И ВОЙТИ'}
              </button>
            </div>
          </form>
        )}
        {/* Диалог подтверждения снятия собственных прав руководителя */}
        {pendingSelfDemotion && (
          <div className="absolute inset-0 z-20 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-5 animate-in fade-in duration-150">
            <div className="w-full max-w-[380px] bg-white rounded-3xl border border-[#EBECEF] shadow-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[#1D2023]">
                    Подтверждение смены роли
                  </h3>
                  <p className="text-xs text-[#626C77] leading-relaxed">
                    Вы снимаете с себя права руководителя. Вкладка управления ролями и журнал группы станут недоступны. Продолжить?
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingSelfDemotion(null)}
                  className="flex-1 h-10 rounded-xl bg-[#F4F5F7] hover:bg-[#E5E7EB] text-[#1D2023] text-xs font-bold transition-colors cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const pending = pendingSelfDemotion;
                    setPendingSelfDemotion(null);
                    if (pending) {
                      void handleUpdateEmployeeRoleOrSubgroup(
                        pending.targetLogin,
                        pending.updates,
                        { skipSelfDemotionConfirm: true }
                      );
                    }
                  }}
                  className="flex-1 h-10 rounded-xl bg-[#E30613] hover:bg-[#CC0511] text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Продолжить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
