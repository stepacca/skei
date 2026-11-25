import { useState, useEffect, useCallback } from 'react';

export interface AISettings {
  assistantEnabled: boolean;
  showAdvancedSelector: boolean;
}

const STORAGE_KEY = 'skei_ai_settings_v1';
const SETTINGS_EVENT = 'skei-ai-settings-changed';

const DEFAULT_SETTINGS: AISettings = {
  assistantEnabled: true,
  showAdvancedSelector: false,
};

function readSettings(): AISettings {
  try {
    if (typeof window === 'undefined') return DEFAULT_SETTINGS;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AISettings>;
    return {
      assistantEnabled:
        typeof parsed.assistantEnabled === 'boolean'
          ? parsed.assistantEnabled
          : DEFAULT_SETTINGS.assistantEnabled,
      showAdvancedSelector:
        typeof parsed.showAdvancedSelector === 'boolean'
          ? parsed.showAdvancedSelector
          : DEFAULT_SETTINGS.showAdvancedSelector,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function useAISettings() {
  const [settings, setSettings] = useState<AISettings>(() => readSettings());

  useEffect(() => {
    const sync = () => setSettings(readSettings());
    window.addEventListener(SETTINGS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SETTINGS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const updateSettings = useCallback((partial: Partial<AISettings>) => {
    const current = readSettings();
    const next: AISettings = {
      ...current,
      ...partial,
      // If assistant is disabled, keep advanced selector state clean or preserved
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
    setSettings(next);
    window.dispatchEvent(new CustomEvent(SETTINGS_EVENT));
  }, []);

  return {
    assistantEnabled: settings.assistantEnabled,
    showAdvancedSelector: settings.showAdvancedSelector,
    setAssistantEnabled: (enabled: boolean) => updateSettings({ assistantEnabled: enabled }),
    setShowAdvancedSelector: (show: boolean) => updateSettings({ showAdvancedSelector: show }),
  };
}
