import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { apiFetch, useAuth } from "../auth";
import { colors, radius, spacing } from "../theme";

type Status = { notice: string; version: string; allowed: boolean };
type Props = { journal?: boolean; disabled?: boolean; onAnalyze?: (version: string) => void };

export function SelfiePrivacy({ journal, disabled, onAnalyze }: Props) {
  const { token } = useAuth();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setStatus(null);
    setChecked(false);
    setConfirm(false);
    setMessage("");
    if (token) {
      apiFetch(token, "/privacy/selfie")
        .then(data => { if (active) setStatus(data); })
        .catch(() => { if (active) setMessage("Impossible de charger votre choix."); });
    }
    return () => { active = false; };
  }, [token, retry]));

  async function change(choice: "allow" | "withdraw" | "delete") {
    if (!token || !status || busy || disabled) return;
    setBusy(true);
    setMessage("");
    try {
      if (choice === "delete") {
        await apiFetch(token, "/privacy/selfie/results", { method: "DELETE" });
        setMessage("Résultats supprimés. Vos photos et votre journal sont inchangés.");
      } else {
        const updated: Status = await apiFetch(token, "/privacy/selfie", {
          method: "PUT", body: JSON.stringify({ choice, version: status.version }),
        });
        setStatus(updated);
        setChecked(false);
        if (updated.allowed) setMessage("Accord enregistré. Vous choisissez quand lancer une analyse.");
        if (!updated.allowed) setMessage("Les prochaines analyses sont désactivées.");
      }
    } catch (e: any) {
      setMessage(e.message || "Réessayez plus tard.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  function button(label: string, action: () => void, danger = false, blocked = false) {
    const color = danger ? colors.error : colors.primary;
    const locked = busy || disabled || blocked;
    return (
      <Pressable accessibilityRole="button" disabled={locked} onPress={action}
        style={{ borderColor: color, borderWidth: 1, borderRadius: radius.button,
          padding: spacing.sm, minHeight: 44, justifyContent: "center", opacity: locked ? 0.5 : 1 }}>
        <Text style={{ color, fontWeight: "600", textAlign: "center" }}>{label}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: spacing.sm, marginVertical: spacing.md }}>
      <Text style={{ fontSize: 17, color: colors.textPrimary, fontWeight: "600" }}>
        Analyse des selfies par Google Gemini
      </Text>
      {status && <>
        <Text style={{ color: colors.textSecondary, lineHeight: 20 }}>{status.notice}</Text>
        {status.allowed ? <>
          {journal && onAnalyze && button("Analyser ma peau avec Gemini", () => onAnalyze(status.version))}
          {!journal && button("Retirer mon accord", () => change("withdraw"))}
        </> : <>
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }}
            disabled={busy || disabled} onPress={() => setChecked(!checked)}
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 }}>
            <Text style={{ fontSize: 23, color: colors.primary }}>{checked ? "☑" : "☐"}</Text>
            <Text style={{ flex: 1, color: colors.textPrimary }}>
              J’autorise OASIS à envoyer mes selfies et les informations indiquées à Google Gemini pour les analyses que je lance.
            </Text>
          </Pressable>
          {button("Autoriser les analyses", () => change("allow"), false, !checked)}
        </>}
        {!journal && (confirm ? <>
          <Text style={{ color: colors.textPrimary }}>
            Supprimer définitivement tous les résultats d’analyse de selfies, y compris les anciens ? Vos photos, vos entrées et votre quota restent inchangés.
          </Text>
          {button("Annuler", () => setConfirm(false))}
          {button("Confirmer la suppression", () => change("delete"), true)}
        </> : button("Supprimer mes résultats d’analyse de selfies", () => setConfirm(true), true))}
      </>}
      {(busy || (!status && !message)) && <ActivityIndicator color={colors.primary} />}
      {!!message && <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>{message}</Text>}
      {!status && !!message && button("Réessayer", () => setRetry(n => n + 1))}
    </View>
  );
}
