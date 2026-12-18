"""
Curate curves with a model trained on examples curated by hand (kept or removed).

Each curve is described by a fixed-length vector of features (`features`): its forward and backward currents on a
common grid of the gate voltage, scaled by the largest current, and a few numbers (current levels, on/off ratio,
Dirac point of each sweep, hysteresis, noise, voltage range). A random forest is trained on the examples and gives,
for each curve to curate, kept or removed and its confidence (the probability of that class).

Needs numpy and scikit-learn (pip install numpy scikit-learn); the rest of the app works without them.
"""
GRID = 40          # points of the common voltage grid of each sweep
SORTED_BY = "Curated_by"     # field of a curve curated by the model: "model" (absent: curated by hand, or uncertain)
CONFIDENCE = "Confidence"   # field of a curve curated by the model: probability of its status, 0.5 to 1
MODEL_FIELDS = (SORTED_BY, CONFIDENCE)
MIN_CV = 3          # examples of each class needed to estimate the accuracy by cross-validation


def by_model(entry):
    return entry.get(SORTED_BY) == "model"


def is_example(entry):
    """A curve curated by hand: kept or removed, and not by the model."""
    return entry.get("Status") in ("kept", "removed") and not by_model(entry)


def _numpy():
    try:
        import numpy
        import sklearn  # noqa: F401
    except ImportError:
        raise RuntimeError("Curating with a model needs numpy and scikit-learn: install them with "
                           "'python3 -m pip install numpy scikit-learn', then start the app again.") from None
    return numpy


def features(entry):
    """The features of one curve (a list of floats, always of the same length)."""
    np = _numpy()
    tiny = 1e-15
    V_for, V_back = np.asarray(entry["V_for"], float), np.asarray(entry["V_back"], float)
    I_for, I_back = np.asarray(entry["I_for"], float), np.asarray(entry["I_back"], float)
    V_all, I_all = np.concatenate([V_for, V_back]), np.concatenate([I_for, I_back])
    lo, hi = float(V_all.min()), float(V_all.max())
    grid = np.linspace(lo, hi, GRID) if hi > lo else np.full(GRID, lo)
    scale = float(np.abs(I_all).max()) or tiny

    def on_grid(V, I):  # the current at the grid voltages (np.interp needs increasing voltages)
        order = np.argsort(V, kind="stable")
        return np.interp(grid, V[order], I[order])

    G_for, G_back = on_grid(V_for, I_for), on_grid(V_back, I_back)
    absI = np.abs(I_all)
    dirac_for = float(V_for[np.argmin(np.abs(I_for))])  # voltage of the smallest current of each sweep
    dirac_back = float(V_back[np.argmin(np.abs(I_back))])
    noise = float(np.std(np.diff(I_for, 2))) / scale if len(I_for) > 2 else 0.0
    scalars = [np.log10(scale), np.log10(float(absI.min()) + tiny), np.log10(scale / (float(absI.min()) + tiny)),
               dirac_for, dirac_back, dirac_back - dirac_for, float(np.mean(np.abs(G_for - G_back))) / scale, noise,
               lo, hi, len(V_for), float(np.sign(I_all[np.argmax(absI)]))]
    return list(G_for / scale) + list(G_back / scale) + scalars


def train_and_predict(examples, targets, seed=0):
    """
    Trains a random forest on `examples` (curves kept or removed) and curates `targets`.
    Returns (predictions [(status, confidence), ...] in the order of `targets`, accuracy estimated by
    cross-validation, or None when there are too few examples). Raises ValueError without examples of both statuses.
    """
    np = _numpy()
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.model_selection import StratifiedKFold, cross_val_score

    labels = [e["Status"] for e in examples]
    n_kept, n_removed = labels.count("kept"), labels.count("removed")
    if not n_kept or not n_removed:
        raise ValueError(f"The model needs examples of both kept and removed curves curated by hand (now {n_kept} "
                         f"kept, {n_removed} removed).")
    X = np.array([features(e) for e in examples])
    y = np.array(labels)
    forest = lambda: RandomForestClassifier(n_estimators=300, class_weight="balanced", random_state=seed, n_jobs=-1)
    accuracy = None
    if min(n_kept, n_removed) >= MIN_CV:
        folds = StratifiedKFold(n_splits=min(5, n_kept, n_removed), shuffle=True, random_state=seed)
        accuracy = float(cross_val_score(forest(), X, y, cv=folds, scoring="balanced_accuracy").mean())
    if not targets:
        return [], accuracy
    model = forest().fit(X, y)
    proba = model.predict_proba(np.array([features(e) for e in targets]))
    classes = list(model.classes_)
    return [(classes[int(k)], float(p[k])) for p in proba for k in [int(np.argmax(p))]], accuracy
