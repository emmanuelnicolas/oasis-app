import React, { useEffect, useState } from "react";
import { Alert, Button, Platform, Switch, Text, TextInput, View } from "react-native";
import { apiFetch } from "../../auth";
import { colors, spacing } from "../../theme";
import {
  productRemindersEnabled,
  requestNotificationPermission,
  setProductRemindersEnabled,
  syncProductReminders,
} from "../../services/notificationService";
import type { LinkedProduct } from "../../types/journal";

const metrics = {
  hydration: "Hydratation",
  glow: "Éclat",
  texture: "Texture",
  irritation: "Irritation",
  breakouts: "Boutons",
  redness: "Rougeurs",
};

const milestones = [3, 7, 14, 28] as const;
const usageOptions = {
  regular: "Régulièrement",
  occasional: "Parfois",
  none: "Pas utilisé",
  unknown: "Je ne sais pas",
};
const changeOptions = { yes: "Oui", no: "Non", unknown: "Je ne sais pas" };
const outcomes: Record<string, string> = {
  improved: "Amélioration déclarée depuis le début du suivi.",
  worsened: "Dégradation déclarée depuis le début du suivi.",
  stable: "Indicateur stable dans les bilans.",
  mixed: "Les bilans montrent des résultats différents.",
  routine_changed: "Votre routine a changé pendant le suivi. La contribution de ce produit reste indéterminée.",
  insufficient_evidence: "Il faut davantage de bilans comparables pour dégager une tendance.",
};

type Metric = keyof typeof metrics;
type Day = (typeof milestones)[number];
type Usage = keyof typeof usageOptions;
type RoutineChange = keyof typeof changeOptions;
type Trial = {
  trial_id: string;
  product_name: string;
  started_on: string;
  metric: Metric;
  baseline: number;
  baseline_routine: string;
  elapsed_days: number;
  outcome: string;
  reviews: Partial<Record<Day, {
    rating: number;
    usage: Usage;
    routine_changed: RoutineChange;
    recorded_at: string;
  }>>;
};

function Choices<T extends string>({
  options, value, onSelect,
}: {
  options: Record<T, string>;
  value: T | null;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
      {(Object.keys(options) as T[]).map((key) => (
        <Button key={key} title={options[key]} disabled={value === key} onPress={() => onSelect(key)} />
      ))}
    </View>
  );
}

export type IngredientClue = {
  ingredient: string;
  metric: Metric;
  product_count: number;
  outcomes: { improved: number; worsened: number; stable: number; mixed: number };
};

export function ProductTrialsCard({
  token, products, ingredientClues, onObservationsChanged,
}: {
  token: string | null;
  products: LinkedProduct[];
  ingredientClues: IngredientClue[];
  onObservationsChanged: () => Promise<void>;
}) {
  const [trials, setTrials] = useState<Trial[]>([]);
  const [loadedToken, setLoadedToken] = useState<string | null>(null);
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [updatingReminders, setUpdatingReminders] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [product, setProduct] = useState("");
  const [date, setDate] = useState("");
  const [routine, setRoutine] = useState("");
  const [metric, setMetric] = useState<Metric>("hydration");
  const [rating, setRating] = useState("");
  const [review, setReview] = useState<{ trial: Trial; day: Day } | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [changed, setChanged] = useState<RoutineChange | null>(null);

  useEffect(() => {
    setTrials([]);
    setLoadedToken(null);
    setRemindersEnabled(false);
    if (!token) return;
    let active = true;
    apiFetch(token, "/product-trials")
      .then((items) => {
        if (!active) return;
        setTrials(items || []);
        setLoadedToken(token);
      })
      .catch(() => { if (active) setError("Impossible de charger les suivis produits."); });
    productRemindersEnabled()
      .then((enabled) => { if (active) setRemindersEnabled(enabled); })
      .catch(() => { if (active) setError("Impossible de lire le réglage des rappels."); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    if (!token || loadedToken !== token || !remindersEnabled) return;
    let active = true;
    const reviews = trials.flatMap((trial) => {
      const [year, month, day] = trial.started_on.split("-").map(Number);
      return milestones.filter((milestone) => !trial.reviews[milestone]).map((milestone) => ({
        trialId: trial.trial_id,
        day: milestone,
        dueDate: new Date(year, month - 1, day + milestone, 19),
      }));
    });
    syncProductReminders(reviews).catch(() => {
      if (active) setError("Impossible de programmer les rappels de bilan.");
    });
    return () => { active = false; };
  }, [token, loadedToken, remindersEnabled, trials]);

  const toggleReminders = async (enabled: boolean) => {
    setUpdatingReminders(true);
    setError("");
    try {
      if (enabled && !(await requestNotificationPermission())) {
        setError("Autorisez les notifications dans les réglages de l’appareil pour recevoir les rappels.");
        return;
      }
      await setProductRemindersEnabled(enabled);
      setRemindersEnabled(enabled);
    } catch {
      setError("Impossible de modifier les rappels de bilan.");
    } finally {
      setUpdatingReminders(false);
    }
  };

  const latestMilestone = (trial: Trial) =>
    [...milestones].reverse().find((day) => day <= trial.elapsed_days);

  const pendingReviews = trials.flatMap((trial) => {
    const day = latestMilestone(trial);
    return day === undefined || trial.reviews[day] ? [] : [{ trial, day }];
  });

  const openReview = (trial: Trial, day: Day) => {
    const previous = trial.reviews[day];
    setError("");
    setRating(previous ? String(previous.rating) : "");
    setUsage(previous?.usage ?? null);
    setChanged(previous?.routine_changed ?? null);
    setReview({ trial, day });
  };

  const validRating = /^(?:[1-9]|10)$/.test(rating);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Une erreur est survenue.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ padding: spacing.md, gap: spacing.sm, backgroundColor: colors.surface }}>
      {!starting && !review && pendingReviews.length > 0 && (
        <View style={{ gap: spacing.xs }}>
          <Text accessibilityRole="header" style={{ color: colors.textPrimary, fontSize: 18 }}>
            Bilans à compléter
          </Text>
          {pendingReviews.map(({ trial, day }) => (
            <Button
              key={trial.trial_id}
              title={`Bilan J${day} disponible · ${trial.product_name}`}
              disabled={busy}
              onPress={() => openReview(trial, day)}
            />
          ))}
        </View>
      )}
      <Text style={{ color: colors.textPrimary, fontSize: 18 }}>Tester un produit</Text>
      {!!error && <Text accessibilityRole="alert" style={{ color: colors.error }}>{error}</Text>}
      {!starting && !review && Platform.OS !== "web" && (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: colors.textPrimary }}>Rappels de bilan à 19 h</Text>
          <Switch
            accessibilityLabel="Rappels de bilan à 19 h"
            value={remindersEnabled}
            disabled={updatingReminders || !token || loadedToken !== token}
            onValueChange={toggleReminders}
          />
        </View>
      )}
      {!starting && !review && (
        <Button
          title="Commencer un suivi"
          disabled={busy || !products.length}
          onPress={() => { setRating(""); setStarting(true); }}
        />
      )}
      {!products.length && <Text style={{ color: colors.textSecondary }}>Analysez un produit pour commencer.</Text>}
      {starting && (
        <>
          <Text style={{ color: colors.textPrimary }}>Quel produit avez-vous introduit ?</Text>
          {products.map((item) => (
            <Button key={item.analysis_id} title={item.product_name} disabled={product === item.analysis_id} onPress={() => setProduct(item.analysis_id)} />
          ))}
          <Text style={{ color: colors.textPrimary }}>Date de première utilisation</Text>
          <TextInput value={date} onChangeText={setDate} placeholder="AAAA-MM-JJ" accessibilityLabel="Date de première utilisation" style={{ color: colors.textPrimary }} />
          <Text style={{ color: colors.textPrimary }}>Indicateur à suivre</Text>
          <Choices options={metrics} value={metric} onSelect={setMetric} />
          <Text style={{ color: colors.textPrimary }}>Routine avant l’introduction</Text>
          <TextInput value={routine} onChangeText={setRoutine} placeholder="Produits déjà utilisés ou aucune routine" accessibilityLabel="Routine avant l’introduction" maxLength={500} style={{ color: colors.textPrimary }} />
        </>
      )}
      {review && (
        <>
          <Text style={{ color: colors.textPrimary }}>{review.trial.product_name} · J{review.day}</Text>
          <Text style={{ color: colors.textPrimary }}>Avez-vous utilisé le produit depuis le début du suivi ?</Text>
          <Choices options={usageOptions} value={usage} onSelect={setUsage} />
          <Text style={{ color: colors.textPrimary }}>D’autres produits ont-ils changé depuis le début du suivi ?</Text>
          <Choices options={changeOptions} value={changed} onSelect={setChanged} />
        </>
      )}
      {(starting || review) && (
        <>
          <Text style={{ color: colors.textPrimary }}>
            {starting ? "Notez votre peau avant l’introduction" : metrics[review!.trial.metric]} · de 1 (faible) à 10 (élevé)
          </Text>
          <TextInput value={rating} onChangeText={setRating} keyboardType="number-pad" accessibilityLabel="Note de 1 à 10" maxLength={2} style={{ color: colors.textPrimary }} />
          <Button
            title="Enregistrer"
            disabled={busy || !validRating || (starting ? !product || !routine.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) : !usage || !changed)}
            onPress={() => run(async () => {
              if (starting) {
                const trial: Trial = await apiFetch(token, "/product-trials", {
                  method: "POST",
                  body: JSON.stringify({ analysis_id: product, started_on: date, metric, baseline: Number(rating), baseline_routine: routine }),
                });
                setTrials((current) => [trial, ...current]);
                setStarting(false);
                setProduct("");
                setDate("");
                setRoutine("");
              } else if (review) {
                const updated: Trial = await apiFetch(token, `/product-trials/${review.trial.trial_id}/reviews/${review.day}`, {
                  method: "PUT",
                  body: JSON.stringify({ rating: Number(rating), usage, routine_changed: changed }),
                });
                setTrials((current) => current.map((item) => item.trial_id === updated.trial_id ? updated : item));
                setReview(null);
                void onObservationsChanged().catch(() => {});
              }
            })}
          />
          <Button title="Annuler" disabled={busy} onPress={() => { setStarting(false); setReview(null); }} />
        </>
      )}
      {!starting && !review && trials.map((trial) => (
        <View key={trial.trial_id} style={{ gap: spacing.xs }}>
          <Text style={{ color: colors.textPrimary }}>{trial.product_name} · depuis le {trial.started_on}</Text>
          <Text style={{ color: colors.textSecondary }}>{metrics[trial.metric]} au départ · {trial.baseline}/10</Text>
          <Text style={{ color: colors.textSecondary }}>{trial.baseline_routine}</Text>
          <Text style={{ color: colors.textSecondary }}>{outcomes[trial.outcome]}</Text>
          {["improved", "worsened", "stable", "mixed"].includes(trial.outcome) && (
            <Text style={{ color: colors.textSecondary }}>D’autres facteurs peuvent expliquer cette évolution.</Text>
          )}
          {milestones.map((day) => {
            const completedReview = trial.reviews[day];
            if (completedReview) {
              const recordedDate = completedReview.recorded_at.slice(0, 10).split("-").reverse().join("/");
              return (
                <Button
                  key={day}
                  title={`J${day} · ${completedReview.rating}/10 · saisi le ${recordedDate}`}
                  disabled={busy}
                  onPress={() => openReview(trial, day)}
                />
              );
            }

            if (latestMilestone(trial) !== day) return null;
            return (
              <Button
                key={day}
                title={`Bilan J${day}`}
                disabled={busy}
                onPress={() => openReview(trial, day)}
              />
            );
          })}
          <Button title="Supprimer le suivi" disabled={busy} onPress={() => Alert.alert(
            "Supprimer ce suivi ?", trial.product_name,
            [
              { text: "Annuler", style: "cancel" },
              { text: "Supprimer", style: "destructive", onPress: () => run(async () => {
                await apiFetch(token, `/product-trials/${trial.trial_id}`, { method: "DELETE" });
                setTrials((current) => current.filter((item) => item.trial_id !== trial.trial_id));
                void onObservationsChanged().catch(() => {});
              }) },
            ],
          )} />
        </View>
      ))}
      {!starting && !review && ingredientClues.length > 0 && (
        <View style={{ gap: spacing.xs }}>
          <Text style={{ color: colors.textPrimary }}>Pistes sur les ingrédients</Text>
          <Text style={{ color: colors.textSecondary }}>
            Ces ingrédients sont présents dans plusieurs produits suivis. Leur contribution reste indéterminée.
          </Text>
          {ingredientClues.map((clue) => {
            const results = [
              [clue.outcomes.improved, "en amélioration"],
              [clue.outcomes.worsened, "en dégradation"],
              [clue.outcomes.stable, "stables"],
              [clue.outcomes.mixed, "aux résultats variables"],
            ].filter(([count]) => Number(count) > 0);
            return (
              <View key={`${clue.metric}:${clue.ingredient}`}>
                <Text style={{ color: colors.textPrimary }}>
                  {clue.ingredient} · {metrics[clue.metric]} · {clue.product_count} produits
                </Text>
                <Text style={{ color: colors.textSecondary }}>
                  {results.map(([count, label]) => `${count} ${label}`).join(" · ")}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
