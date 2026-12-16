import React, { useState } from "react";
import { ActivityIndicator, Platform, Text, TouchableOpacity, View } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { API } from "../auth";
import { colors, radius, spacing } from "../theme";

async function download(token: string) {
  const url = API + "/account/export";
  const headers = { Authorization: "Bearer " + token };
  const name = "OASIS-" + Date.now() + ".zip";
  if (Platform.OS === "web") {
    const response = await fetch(url, { headers, cache: "no-store" });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/zip")) {
      throw new Error("Export failed");
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return;
  }
  if (!FS.cacheDirectory || !(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing unavailable");
  }
  const uri = FS.cacheDirectory + name;
  const remove = () => FS.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  let shared = false;
  try {
    const result = await FS.downloadAsync(url, uri, { headers });
    if (result.status !== 200 || !result.mimeType?.includes("application/zip")) {
      throw new Error("Export failed");
    }
    await Sharing.shareAsync(uri, {
      mimeType: "application/zip",
      UTI: "public.zip-archive",
      dialogTitle: "Enregistrer mes données OASIS",
    });
    shared = true;
  } finally {
    // Android may return before the receiving app has finished reading.
    if (shared && Platform.OS === "android") setTimeout(remove, 60000);
    else await remove();
  }
}

export function AccountExport({ token }: { token: string | null }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function start() {
    if (!token || busy) return;
    setBusy(true);
    setError(false);
    try {
      await download(token);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ marginVertical: spacing.md, gap: spacing.sm }}>
      <Text style={{ color: colors.textPrimary, fontWeight: "600", fontSize: 17 }}>
        Mes données personnelles
      </Text>
      <Text style={{ color: colors.textSecondary, lineHeight: 20 }}>
        Votre archive ZIP contient votre profil, vos analyses, vos routines et votre journal avec ses photos. Conservez-la dans un endroit privé.
        {Platform.OS === "ios" && " Choisissez « Enregistrer dans Fichiers » pour en garder une copie."}
      </Text>
      <TouchableOpacity
        accessibilityRole="button"
        testID="export-account-btn"
        disabled={busy || !token}
        onPress={start}
        style={{ borderColor: colors.primary, borderWidth: 1, borderRadius: radius.button,
          padding: spacing.md, alignItems: "center", gap: spacing.xs }}
      >
        {busy && <ActivityIndicator color={colors.primary} />}
        <Text style={{ color: colors.primary, fontWeight: "600", textAlign: "center" }}>
          {busy ? "Préparation de votre archive…" : "Télécharger mes données"}
        </Text>
      </TouchableOpacity>
      {error && <Text accessibilityRole="alert" style={{ color: colors.error }}>
        Impossible de récupérer votre archive. Vérifiez votre connexion et réessayez.
      </Text>}
    </View>
  );
}
