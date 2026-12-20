import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen, Search, Plus, SlidersHorizontal, Languages, StickyNote, Star,
  MessageSquareText, Pencil, Trash2, X, Check, ChevronDown, Upload,
  RefreshCw, LogOut, Menu, Tag, Sparkles, BookMarked, AlertCircle,
  Eye, EyeOff, Download, Cloud, Wifi, ArrowUpRight
} from "lucide-react";
import { isConfigured, supabase } from "./supabase";

const TYPES = [
  { id: "word", label: "Слова", icon: Languages },
  { id: "expression", label: "Выражения", icon: MessageSquareText },
  { id: "note", label: "Заметки", icon: StickyNote },
];

const EMPTY_FORM = {
  entry_type: "word", title: "", serbian: "", translation: "",
  part_of_speech: "", notes: "", examples: "", categoryIds: []
};

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\n;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function parseCSV(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && quoted && text[i + 1] === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); if (row.some(v => v.trim())) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell); if (row.some(v => v.trim())) rows.push(row);
  if (rows.length < 2) return [];
  const norm = s => s.trim().toLowerCase().replaceAll("ё", "е").replace(/[\s_-]+/g, "");
  const aliases = {
    type: ["type", "тип", "entrytype"],
    title: ["title", "заголовок", "название"],
    serbian: ["serbian", "сербский", "слово", "фраза"],
    translation: ["translation", "перевод", "значение"],
    part_of_speech: ["partofspeech", "частьречи", "частьречи"],
    notes: ["notes", "заметки", "пояснение", "пояснения"],
    examples: ["examples", "пример", "примеры"],
    categories: ["categories", "категории", "категория"],
    is_favorite: ["is_favorite", "isfavorite", "избранное", "favorite"]
  };
  const headers = rows[0].map(norm);
  const index = key => headers.findIndex(h => aliases[key].includes(h));
  return rows.slice(1).map(r => {
    const get = key => { const i = index(key); return i < 0 ? "" : (r[i] || "").trim(); };
    const rawType = get("type").toLowerCase();
    const entry_type = ["expression", "выражение", "фраза"].includes(rawType) ? "expression"
      : ["note", "заметка", "правило"].includes(rawType) ? "note" : "word";
    return {
      entry_type, title: get("title"), serbian: get("serbian"),
      translation: get("translation"), part_of_speech: get("part_of_speech"),
      notes: get("notes"), examples: get("examples"),
      categories: get("categories").split(/[|;]/).map(s => s.trim()).filter(Boolean),
      is_favorite: ["true", "1", "yes", "да"].includes(get("is_favorite").toLowerCase())
    };
  }).filter(r => r.title || r.serbian || r.translation || r.notes || r.examples);
}

function App() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authMessageType, setAuthMessageType] = useState("error");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [entries, setEntries] = useState([]);
  const [categories, setCategories] = useState([]);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [favoriteOnly, setFavoriteOnly] = useState(false);
const [favoriteBusyIds, setFavoriteBusyIds] = useState(() => new Set());
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [categoryName, setCategoryName] = useState("");
  const [categoryEdit, setCategoryEdit] = useState(null);
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [csvPreview, setCsvPreview] = useState(null);
  const [jsonPreview, setJsonPreview] = useState(null);
const jsonFileRef = useRef(null);
const fileRef = useRef(null);
const searchRef = useRef(null);

// Защита от гонки начальной загрузки сессии
const authEventReceived = useRef(false);

// Идентификатор последнего запроса данных
const loadRequestId = useRef(0);

  const notify = (message, type = "success") => {
    setToast({ message, type });
    window.clearTimeout(notify.timer);
    notify.timer = window.setTimeout(() => setToast(null), 3200);
  };


useEffect(() => {
  if (!isConfigured) {
    setAuthReady(true);
    return;
  }

  const { data: listener } = supabase.auth.onAuthStateChange(
    (event, nextSession) => {
      authEventReceived.current = true;
      setSession(nextSession);

      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
        setAuthMode("update-password");
        setAuthMessage("");
        setNewPassword("");
        setConfirmPassword("");
      }
    }
  );

  supabase.auth.getSession().then(({ data, error }) => {
    // Если listener уже сообщил о новой сессии,
    // не перезаписываем её результатом старого запроса.
    if (!authEventReceived.current) {
      if (error) {
        setAuthMessage(error.message);
      }

      setSession(data?.session ?? null);
    }

    setAuthReady(true);
  });

  return () => listener.subscription.unsubscribe();
}, []);



const loadData = useCallback(async (quiet = false) => {
  if (!session?.user?.id) return;

  const requestId = ++loadRequestId.current;

  if (!quiet) setLoading(true);

  try {
    const [entryRes, categoryRes, linksRes] = await Promise.all([
      supabase.from("entries").select("*").order("updated_at", { ascending: false }),
      supabase.from("categories").select("*").order("name"),
      supabase.from("entry_categories").select("entry_id,category_id")
    ]);

    // Если после этого запроса начался более свежий,
    // результат старого больше не используем.
    if (requestId !== loadRequestId.current) return;

    if (entryRes.error || categoryRes.error || linksRes.error) {
      notify(
        entryRes.error?.message ||
        categoryRes.error?.message ||
        linksRes.error?.message ||
        "Не удалось загрузить данные",
        "error"
      );
    } else {
      const linksByEntry = {};

      (linksRes.data || []).forEach(link => {
        (linksByEntry[link.entry_id] ||= []).push(link.category_id);
      });

      setEntries(
        (entryRes.data || []).map(e => ({
          ...e,
          categoryIds: linksByEntry[e.id] || []
        }))
      );

      setCategories(categoryRes.data || []);
    }
  } catch (error) {
    if (requestId === loadRequestId.current) {
      notify(error.message || "Не удалось загрузить данные", "error");
    }
  } finally {
    if (requestId === loadRequestId.current && !quiet) {
      setLoading(false);
    }
  }
}, [session?.user?.id]);


  useEffect(() => { loadData(); }, [loadData]);

useEffect(() => {
  if (!session) return;

  let refreshScheduled = false;

  const refresh = () => {
    if (refreshScheduled) return;

    refreshScheduled = true;

    Promise.resolve().then(() => {
      refreshScheduled = false;
      loadData(true);
    });
  };

  const onFocus = () => refresh();

  const onVisible = () => {
    if (document.visibilityState === "visible") {
      refresh();
    }
  };

  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisible);

  return () => {
    window.removeEventListener("focus", onFocus);
    document.removeEventListener("visibilitychange", onVisible);
  };
}, [session, loadData]);


  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return entries.filter(entry => {
      const typeOk = typeFilter === "all" || entry.entry_type === typeFilter;
      const categoryOk = categoryFilter === "all" || entry.categoryIds?.includes(categoryFilter);
      const favoriteOk = !favoriteOnly || entry.is_favorite;
      const haystack = [entry.title, entry.serbian, entry.translation, entry.part_of_speech, entry.notes, entry.examples]
        .join(" ").toLocaleLowerCase();
      return typeOk && categoryOk && favoriteOk && (!q || haystack.includes(q));
    });
  }, [entries, query, typeFilter, categoryFilter, favoriteOnly]);

  const openNew = () => {
    const defaultType = typeFilter === "all" ? "word" : typeFilter;
    setEditing(null);
    setForm({ ...EMPTY_FORM, entry_type: defaultType });
    setModal(true);
  };
  const openEdit = entry => {
    setEditing(entry.id);
    setForm({
      entry_type: entry.entry_type, title: entry.title || "", serbian: entry.serbian || "",
      translation: entry.translation || "", part_of_speech: entry.part_of_speech || "",
      notes: entry.notes || "", examples: entry.examples || "", categoryIds: entry.categoryIds || []
    });
    setModal(true);
  };

  const saveEntry = async e => {
    e.preventDefault();
    if (!form.title.trim() && !form.serbian.trim() && !form.translation.trim() && !form.notes.trim() && !form.examples.trim()) {
      notify("Добавь хотя бы немного текста", "error"); return;
    }
    setBusy(true);
    const payload = {
      entry_type: form.entry_type, title: form.title.trim(), serbian: form.serbian.trim(),
      translation: form.translation.trim(), part_of_speech: form.part_of_speech.trim(),
      notes: form.notes.trim(), examples: form.examples.trim(), user_id: session.user.id
    };
    let entryId = editing;
    let error;
    if (editing) {
      ({ error } = await supabase.from("entries").update(payload).eq("id", editing));
    } else {
      const result = await supabase.from("entries").insert(payload).select("id").single();
      error = result.error; entryId = result.data?.id;
    }
    if (!error && entryId) {
      const { error: removeError } = await supabase.from("entry_categories").delete().eq("entry_id", entryId);
      error = removeError;
      if (!error && form.categoryIds.length) {
        const rows = form.categoryIds.map(category_id => ({ entry_id: entryId, category_id, user_id: session.user.id }));
        const { error: linkError } = await supabase.from("entry_categories").insert(rows);
        error = linkError;
      }
    }
    setBusy(false);
    if (error) { notify(error.message, "error"); return; }
    setModal(false); notify(editing ? "Изменения сохранены" : "Запись добавлена"); loadData(true);
  };

  const deleteEntry = async entry => {
    if (!window.confirm("Удалить эту запись?")) return;
    const { error } = await supabase.from("entries").delete().eq("id", entry.id);
    if (error) notify(error.message, "error");
    else { setEntries(old => old.filter(e => e.id !== entry.id)); notify("Запись удалена"); }
  };

const toggleFavorite = async entry => {
  if (favoriteBusyIds.has(entry.id)) return;

  const nextValue = !entry.is_favorite;

  setFavoriteBusyIds(old => new Set(old).add(entry.id));

  try {
    const { error } = await supabase
      .from("entries")
      .update({ is_favorite: nextValue })
      .eq("id", entry.id);

    if (error) {
      notify(error.message, "error");
      return;
    }

    setEntries(old =>
      old.map(e =>
        e.id === entry.id
          ? { ...e, is_favorite: nextValue }
          : e
      )
    );

    notify(nextValue ? "Добавлено в избранное" : "Убрано из избранного");
  } catch (error) {
    notify(error.message || "Не удалось обновить избранное", "error");
  } finally {
    setFavoriteBusyIds(old => {
      const next = new Set(old);
      next.delete(entry.id);
      return next;
    });
  }
};

  const saveCategory = async e => {
    e.preventDefault();
    const name = categoryName.trim();
    if (!name) return;
    setBusy(true);
    let result;
    if (categoryEdit) result = await supabase.from("categories").update({ name }).eq("id", categoryEdit);
    else result = await supabase.from("categories").insert({ name, user_id: session.user.id });
    setBusy(false);
    if (result.error) notify(result.error.code === "23505" ? "Такая категория уже существует" : result.error.message, "error");
    else {
      setCategoryName(""); setCategoryEdit(null); await loadData(true); notify("Категории обновлены");
    }
  };

  const removeCategory = async category => {
    if (!window.confirm(`Удалить категорию «${category.name}»? Записи останутся, категория просто отвяжется от них.`)) return;
    const { error } = await supabase.from("categories").delete().eq("id", category.id);
    if (error) notify(error.message, "error");
    else {
      setCategories(old => old.filter(c => c.id !== category.id));
      setEntries(old => old.map(e => ({ ...e, categoryIds: e.categoryIds.filter(id => id !== category.id) })));
      if (categoryFilter === category.id) setCategoryFilter("all");
      notify("Категория удалена");
    }
  };

  const signIn = async e => {
    e.preventDefault(); setBusy(true); setAuthMessage("");
    const result = authMode === "signup"
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
   if (result.error) {
  setAuthMessageType("error");
  setAuthMessage(result.error.message);
} else if (authMode === "signup" && !result.data.session) {
  setAuthMessageType("success");
  setAuthMessage("Проверь почту и подтверди регистрацию. После этого вернись сюда и войди.");
}
};

  const requestPasswordReset = async e => {
  e.preventDefault();
  setBusy(true);
  setAuthMessage("");

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      {
        redirectTo: window.location.origin,
      }
    );

if (error) {
  setAuthMessageType("error");
  setAuthMessage(error.message);
} else {
  setAuthMessageType("success");
  setAuthMessage(
    "Если для этого адреса есть аккаунт, мы отправили письмо со ссылкой для восстановления пароля."
  );
}
  } catch (error) {
    setAuthMessageType("error");
    setAuthMessage(error.message || "Не удалось отправить письмо.");
  } finally {
    setBusy(false);
  }
};

const updatePassword = async e => {
  e.preventDefault();
  setAuthMessage("");

  if (newPassword.length < 6) {
    setAuthMessageType("error");
    setAuthMessage("Пароль должен содержать не менее 6 символов.");
    return;
  }

  if (newPassword !== confirmPassword) {
    setAuthMessageType("error");
    setAuthMessage("Пароли не совпадают.");
    return;
  }

  setBusy(true);

  try {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      setAuthMessageType("error");
      setAuthMessage(error.message);
      return;
    }

    const { error: signOutError } = await supabase.auth.signOut();

    if (signOutError) {
      setAuthMessage(
        "Пароль изменён, но не удалось завершить сессию. Попробуй обновить страницу."
      );
      return;
    }

    setRecoveryMode(false);
    setAuthMode("login");
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setAuthMessageType("success");
    setAuthMessage("Пароль успешно изменён. Теперь войди с новым паролем.");
  } catch (error) {
    setAuthMessageType("error");
    setAuthMessage(error.message || "Не удалось изменить пароль.");
  } finally {
    setBusy(false);
  }
};

  const importFile = async file => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCSV(text);
    if (!parsed.length) { notify("Не нашла записей. Проверь заголовки CSV.", "error"); return; }
    setCsvPreview(parsed);
  };

  const confirmImport = async () => {
    if (!csvPreview?.length) return;
    setBusy(true);
    const categoryMap = new Map(categories.map(c => [c.name.toLocaleLowerCase(), c.id]));
    const needed = [...new Set(csvPreview.flatMap(row => row.categories))].filter(name => !categoryMap.has(name.toLocaleLowerCase()));
    let error = null;
    if (needed.length) {
      const { data, error: catError } = await supabase.from("categories")
        .insert(needed.map(name => ({ name, user_id: session.user.id }))).select();
      error = catError;
      (data || []).forEach(c => categoryMap.set(c.name.toLocaleLowerCase(), c.id));
    }
    if (!error) {
      const payload = csvPreview.map(row => ({
        user_id: session.user.id, entry_type: row.entry_type,
        title: row.title, serbian: row.serbian, translation: row.translation,
        part_of_speech: row.part_of_speech, notes: row.notes, examples: row.examples,
        is_favorite: row.is_favorite
      }));
      const { data: inserted, error: insertError } = await supabase.from("entries").insert(payload).select("id");
      error = insertError;
      if (!error) {
        const links = [];
        inserted.forEach((entry, i) => csvPreview[i].categories.forEach(name => {
          const category_id = categoryMap.get(name.toLocaleLowerCase());
          if (category_id) links.push({ entry_id: entry.id, category_id, user_id: session.user.id });
        }));
        if (links.length) {
          const { error: linkError } = await supabase.from("entry_categories").insert(links);
          error = linkError;
        }
      }
    }
    setBusy(false);
    if (error) notify(error.message, "error");
    else { notify(`Импортировано записей: ${csvPreview.length}`); setCsvPreview(null); loadData(true); }
  };

 const exportCSV = () => {
  const header = ["type","title","serbian","translation","part_of_speech","notes","examples","categories","is_favorite"];
  const rows = entries.map(e => [
    e.entry_type, e.title, e.serbian, e.translation, e.part_of_speech, e.notes, e.examples,
    (e.categoryIds || []).map(id => categories.find(c => c.id === id)?.name).filter(Boolean).join("|"),
    e.is_favorite ? "true" : "false"
  ]);
    const csv = [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "moj-recnik-export.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const exportJSON = () => {
  const backup = {
    app: "Moj Recnik",
    version: 1,
    exportedAt: new Date().toISOString(),
    entries,
    categories,
    entry_categories: entries.flatMap(entry =>
      (entry.categoryIds || []).map(category_id => ({
        entry_id: entry.id,
        category_id
      }))
    )
  };

  const blob = new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json;charset=utf-8" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `moj-recnik-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);

  notify("Резервная копия скачана");
};

const handleJSONImport = async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const backup = JSON.parse(text);

    if (
      backup.app !== "Moj Recnik" ||
      backup.version !== 1 ||
      !Array.isArray(backup.entries) ||
      !Array.isArray(backup.categories) ||
      !Array.isArray(backup.entry_categories)
    ) {
      throw new Error("Файл не является корректной резервной копией Moj Recnik");
    }

    const validEntries = backup.entries.every(entry =>
      entry &&
      typeof entry.id === "string" &&
      typeof entry.entry_type === "string" &&
      typeof entry.serbian === "string" &&
      typeof entry.translation === "string"
    );

    const validCategories = backup.categories.every(category =>
      category &&
      typeof category.id === "string" &&
      typeof category.name === "string"
    );

    const validLinks = backup.entry_categories.every(link =>
      link &&
      typeof link.entry_id === "string" &&
      typeof link.category_id === "string"
    );

    if (!validEntries || !validCategories || !validLinks) {
      throw new Error("В файле обнаружены записи с некорректной структурой");
    }

    setJsonPreview(backup);
    notify("Резервная копия проверена");
  } catch (error) {
    setJsonPreview(null);
    notify(error.message || "Не удалось прочитать JSON-файл", "error");
  }

  event.target.value = "";
};


const restoreJSON = async () => {
  if (!jsonPreview || !session?.user?.id || busy) return;

  const confirmed = window.confirm(
    `Внимание! Все текущие записи и категории будут заменены данными из резервной копии.\n\n` +
    `Будет восстановлено:\n` +
    `Записей: ${jsonPreview.entries.length}\n` +
    `Категорий: ${jsonPreview.categories.length}\n\n` +
    `Продолжить?`
  );

  if (!confirmed) return;

  setBusy(true);

  try {
    const { data, error } = await supabase.rpc(
      "restore_moj_recnik_backup",
      { p_backup: jsonPreview }
    );

    if (error) throw error;

    setJsonPreview(null);

    await loadData(true);

    notify(
      `Восстановлено записей: ${data.entries}, категорий: ${data.categories}`
    );
  } catch (error) {
    notify(
      error.message || "Не удалось восстановить резервную копию",
      "error"
    );
  } finally {
    setBusy(false);
  }
};


  if (!isConfigured) return <SetupScreen />;
  if (!authReady) return <div className="boot"><div className="brand-mark"><BookOpen /></div><span>Загружаю тетрадь…</span></div>;
  if (!session || recoveryMode) return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand-lockup"><div className="brand-mark"><BookOpen /></div><div><div className="brand-name">Moj Rečnik</div><div className="brand-subtitle">твоя тетрадь сербского</div></div></div>
        <div className="auth-intro"><span className="eyebrow">DOBRO DOŠLI</span><h1>
  {authMode === "signup"
    ? "Создай свою тетрадь"
    : authMode === "forgot"
      ? "Восстановление пароля"
      : authMode === "update-password"
        ? "Новый пароль"
        : "Добро пожаловать"}
</h1><p>
  {authMode === "forgot"
    ? "Укажи email, с которым регистрировался. Мы отправим ссылку для восстановления."
    : authMode === "update-password"
      ? "Придумай новый пароль для своей тетради."
      : "Сохраняй слова, выражения и языковые заметки. Всё будет доступно с телефона и компьютера."}
</p></div>
       {authMode === "forgot" ? (
  <form className="auth-form" onSubmit={requestPasswordReset}>
    <label>
      Email
      <input
        type="email"
        required
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="you@example.com"
        autoComplete="email"
      />
    </label>

{authMessage && (
  <div className={`inline-message ${authMessageType === "success" ? "inline-message-success" : "inline-message-error"}`}>
    {authMessageType === "success" ? <Check size={16} /> : <AlertCircle size={16} />}
    {authMessage}
  </div>
)}

    <button className="primary-button full" disabled={busy}>
      {busy ? "Отправляем…" : "Отправить ссылку"}
      <ArrowUpRight size={17} />
    </button>
  </form>
) : authMode === "update-password" ? (
  <form className="auth-form" onSubmit={updatePassword}>
    <label>
      Новый пароль
      <input
        type="password"
        required
        minLength="6"
        value={newPassword}
        onChange={e => setNewPassword(e.target.value)}
        placeholder="Не менее 6 символов"
        autoComplete="new-password"
      />
    </label>

    <label>
      Повтори новый пароль
      <input
        type="password"
        required
        minLength="6"
        value={confirmPassword}
        onChange={e => setConfirmPassword(e.target.value)}
        placeholder="Повтори пароль"
        autoComplete="new-password"
      />
    </label>

    {authMessage && (
  <div className={`inline-message ${authMessageType === "success" ? "inline-message-success" : "inline-message-error"}`}>
    {authMessageType === "success" ? <Check size={16} /> : <AlertCircle size={16} />}
    {authMessage}
  </div>
)}

    <button className="primary-button full" disabled={busy}>
      {busy ? "Сохраняем…" : "Сохранить новый пароль"}
      <ArrowUpRight size={17} />
    </button>
  </form>
) : (
  <form className="auth-form" onSubmit={signIn}>
    <label>
      Email
      <input
        type="email"
        required
        value={email}
        onChange={e => setEmail(e.target.value)}
        placeholder="you@example.com"
        autoComplete="email"
      />
    </label>

    <label>
      Пароль
      <div className="password-wrap">
        <input
          type={showPassword ? "text" : "password"}
          required
          minLength="6"
          value={password}
          onChange={e => setPassword(e.target.value)}
          placeholder="Не менее 6 символов"
          autoComplete={authMode === "signup" ? "new-password" : "current-password"}
        />
        <button
          type="button"
          className="reveal"
          onClick={() => setShowPassword(!showPassword)}
        >
          {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </label>

    {authMode === "login" && (
      <button
        type="button"
        className="auth-forgot"
        onClick={() => {
          setAuthMode("forgot");
          setAuthMessage("");
        }}
      >
        Забыли пароль?
      </button>
    )}

    {authMessage && (
  <div className={`inline-message ${authMessageType === "success" ? "inline-message-success" : "inline-message-error"}`}>
    {authMessageType === "success" ? <Check size={16} /> : <AlertCircle size={16} />}
    {authMessage}
  </div>
)}

    <button className="primary-button full" disabled={busy}>
      {busy
        ? "Подожди…"
        : authMode === "signup"
          ? "Зарегистрироваться"
          : "Войти"}
      <ArrowUpRight size={17} />
    </button>
  </form>
)}
        <div className="auth-switch">
  {authMode === "forgot" || authMode === "update-password" ? (
    <button
    onClick={async () => {
  if (authMode === "update-password") {
    await supabase.auth.signOut();
  }

  setRecoveryMode(false);
  setAuthMode("login");
  setAuthMessage("");
  setNewPassword("");
  setConfirmPassword("");
}}
    >
      Вернуться ко входу
    </button>
  ) : (
    <>
      {authMode === "signup" ? "Уже есть аккаунт?" : "Впервые здесь?"}
      {" "}
      <button
        onClick={() => {
          setAuthMode(authMode === "signup" ? "login" : "signup");
          setAuthMessage("");
        }}
      >
        {authMode === "signup" ? "Войти" : "Создать аккаунт"}
      </button>
    </>
  )}
</div>
        <div className="privacy-note"><Cloud size={15}/> У каждого пользователя свой отдельный словарь</div>
      </div>
    </div>
  );

return (
  <div className="app-shell">
    <button
      type="button"
      className={`mobile-menu-backdrop ${mobileMenuOpen ? "visible" : ""}`}
      onClick={() => setMobileMenuOpen(false)}
      aria-label="Закрыть меню"
      tabIndex={mobileMenuOpen ? 0 : -1}
    />

    <aside className={`sidebar ${mobileMenuOpen ? "mobile-open" : ""}`}>
        <div className="brand-lockup"><div className="brand-mark"><BookOpen /></div><div><div className="brand-name">Moj Rečnik</div><div className="brand-subtitle">твоя тетрадь сербского</div></div></div>
        <div className="side-section" onClick={() => setMobileMenuOpen(false)}>
          <div className="side-label">БИБЛИОТЕКА</div>
          <button className={`nav-item ${!favoriteOnly && typeFilter === "all" && categoryFilter === "all" ? "active" : ""}`} onClick={() => { setTypeFilter("all"); setCategoryFilter("all"); setFavoriteOnly(false); }}><BookMarked size={18}/>Все записи<span className="nav-count">{entries.length}</span></button>
          <button
  className={`nav-item ${favoriteOnly ? "active" : ""}`}
  onClick={() => {
    setFavoriteOnly(!favoriteOnly);
    setTypeFilter("all");
    setCategoryFilter("all");
  }}
>
  <Star size={18} />
  Избранное
  <span className="nav-count">
    {entries.filter(e => e.is_favorite).length}
  </span>
</button>
          {TYPES.map(t => {
            const Icon = t.icon;
            return <button key={t.id} className={`nav-item ${typeFilter === t.id ? "active" : ""}`} onClick={() => { setTypeFilter(typeFilter === t.id ? "all" : t.id); setCategoryFilter("all"); setFavoriteOnly(false); }}><Icon size={18}/>{t.label}<span className="nav-count">{entries.filter(e => e.entry_type === t.id).length}</span></button>;
          })}
        </div>
        <div className="side-section categories-section">
          <div className="side-heading"><div className="side-label">МОИ КАТЕГОРИИ</div></div>
          <div className="category-list">
            {categories.map(c => <div key={c.id} className="category-row"><button className={`category-link ${categoryFilter === c.id ? "selected" : ""}`} onClick={() => {
  setCategoryFilter(categoryFilter === c.id ? "all" : c.id);
  setTypeFilter("all");
  setFavoriteOnly(false);
  setMobileMenuOpen(false);
}}><span className="category-dot"/>{c.name}</button><div className="category-actions"><button className="tiny-icon" title="Переименовать" onClick={() => { setCategoryEdit(c.id); setCategoryName(c.name); }}><Pencil size={13}/></button><button className="tiny-icon danger-hover" title="Удалить" onClick={() => removeCategory(c)}><Trash2 size={13}/></button></div></div>)}
            {!categories.length && <p className="empty-side">Пока нет категорий</p>}
          </div>
          {categoryEdit !== null && <form className="category-add" onSubmit={saveCategory}><input id="category-name" value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="Название категории" autoFocus/><button className="tiny-icon" disabled={busy}><Check size={15}/></button><button type="button" className="tiny-icon" onClick={() => { setCategoryEdit(null); setCategoryName(""); }}><X size={15}/></button></form>}
          {categoryEdit === null && <form className="category-add" onSubmit={saveCategory}><input id="category-name" value={categoryName} onChange={e => setCategoryName(e.target.value)} placeholder="+ Новая категория"/><button className="tiny-icon" disabled={busy || !categoryName.trim()}><Plus size={15}/></button></form>}
        </div>
        <div className="sidebar-bottom">
          <div className="sync-status"><span className="online-dot"/><span>Облако подключено</span></div>
          <div className="user-row"><div className="avatar">{session.user.email?.[0]?.toUpperCase() || "Я"}</div><div className="user-email">{session.user.email}</div><button className="tiny-icon" title="Выйти" onClick={() => supabase.auth.signOut()}><LogOut size={16}/></button></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mobile-header-left">
  <button
    type="button"
    className="icon-button mobile-menu-button"
    onClick={() => setMobileMenuOpen(true)}
    aria-label="Открыть меню"
  >
    <Menu size={20} />
  </button>

  <div className="mobile-brand">
    <div className="brand-mark"><BookOpen /></div>
    <span>Moj Rečnik</span>
  </div>
</div>
          <div className="breadcrumb">МОЯ ТЕТРАДЬ <span>/</span> {categoryFilter !== "all" ? categories.find(c => c.id === categoryFilter)?.name : typeFilter === "all" ? "ВСЕ ЗАПИСИ" : TYPES.find(t => t.id === typeFilter)?.label.toUpperCase()}</div>
          <div className="top-actions"><button className="icon-button" onClick={() => loadData()} title="Обновить список"><RefreshCw size={17}/></button><button className="primary-button add-top" onClick={openNew}><Plus size={17}/>Добавить запись</button></div>
        </header>

        <section className="content">
          <div className="page-heading">
            <div><div className="eyebrow">MOJ MALI REČNIK</div><h1>{categoryFilter !== "all" ? categories.find(c => c.id === categoryFilter)?.name : typeFilter === "all" ? "Моя тетрадь" : TYPES.find(t => t.id === typeFilter)?.label}</h1><p>Слова, выражения и заметки — всё, что хочется сохранить.</p></div>
            <div className="heading-stats"><div className="stat-number">{entries.length}</div><div className="stat-label">записей в тетради</div></div>
          </div>

          <div className="search-panel">
            <div className="search-box"><Search size={19}/><input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Найти слово, перевод или фрагмент заметки…"/>{query && <button className="tiny-icon" onClick={() => setQuery("")}><X size={16}/></button>}<kbd>⌘ K</kbd></div>
            <button className={`filter-button ${showFilters ? "pressed" : ""}`} onClick={() => setShowFilters(v => !v)}><SlidersHorizontal size={17}/>Фильтры<ChevronDown size={15}/></button>
          </div>
          {showFilters && <div className="filter-panel"><span>Тип записи</span><select value={typeFilter} onChange={e => setTypeFilter(e.target.value)}><option value="all">Все типы</option>{TYPES.map(t => <option value={t.id} key={t.id}>{t.label}</option>)}</select><span>Категория</span><select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="all">Все категории</option>{categories.map(c => <option value={c.id} key={c.id}>{c.name}</option>)}</select><button className="text-button" onClick={() => { setTypeFilter("all"); setCategoryFilter("all"); }}>Сбросить</button></div>}

          <div className="list-toolbar"><span>{query ? `РЕЗУЛЬТАТЫ ПОИСКА · ${filtered.length}` : `ЗАПИСИ · ${filtered.length}`}</span><div><button
  className="text-button"
  onClick={exportJSON}
  disabled={!entries.length}
>
  <Download size={15}/>
  Бэкап JSON
</button>
<button
  className="text-button"
  onClick={() => jsonFileRef.current?.click()}
>
  <RefreshCw size={15}/>
  Восстановить JSON
</button>

<input
  ref={jsonFileRef}
  type="file"
  accept=".json,application/json"
  hidden
  onChange={handleJSONImport}
/>
<button className="text-button" onClick={exportCSV} disabled={!entries.length}><Download size={15}/>Экспорт CSV</button><button className="text-button" onClick={() => fileRef.current?.click()}><Upload size={15}/>Импорт CSV</button><input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={e => { importFile(e.target.files?.[0]); e.target.value = ""; }}/></div></div>

{jsonPreview && (
  <div className="modal-backdrop">
    <div className="dialog import-dialog">
      <button
        className="modal-close"
        onClick={() => setJsonPreview(null)}
      >
        <X/>
      </button>

      <div className="eyebrow">ВОССТАНОВЛЕНИЕ JSON</div>
      <h2>Резервная копия проверена</h2>

      <p>В файле найдено:</p>

      <p>
        Записей: <strong>{jsonPreview.entries.length}</strong>
        <br/>
        Категорий: <strong>{jsonPreview.categories.length}</strong>
        <br/>
        Связей с категориями: <strong>{jsonPreview.entry_categories.length}</strong>
      </p>


<div className="modal-actions">
  <button
    className="secondary-button"
    onClick={() => setJsonPreview(null)}
    disabled={busy}
  >
    Отмена
  </button>

  <button
    className="primary-button"
    onClick={restoreJSON}
    disabled={busy}
  >
    {busy ? "Восстанавливаю…" : "Заменить данные"}
  </button>
</div>

    </div>
  </div>
)}

          {loading ? <div className="loading-list"><div className="spinner"/><span>Загружаю записи…</span></div> : filtered.length ? <div className="entry-list">
            {filtered.map(entry => (
  <EntryCard
    key={entry.id}
    entry={entry}
    categories={categories}
    onEdit={() => openEdit(entry)}
    onDelete={() => deleteEntry(entry)}
    onToggleFavorite={() => toggleFavorite(entry)}
    favoriteBusy={favoriteBusyIds.has(entry.id)}
  />
))}
          </div> : <div className="empty-state"><div className="empty-illustration"><BookOpen size={31}/><Sparkles size={18}/></div><h2>{query ? "Ничего не нашлось" : "Тетрадь пока пустая"}</h2><p>{query ? "Попробуй другой запрос или сбрось фильтры." : "Сохрани первое слово, выражение или заметку — всё останется под рукой."}</p><button className="primary-button" onClick={query ? () => { setQuery(""); setTypeFilter("all"); setCategoryFilter("all"); } : openNew}>{query ? "Сбросить поиск" : <><Plus size={17}/>Добавить первую запись</>}</button></div>}
        </section>
        <footer className="main-footer"><span><Cloud size={14}/> Данные синхронизируются через облако</span><span>Сделано для любопытства к языку <span className="footer-heart">♥</span></span></footer>
      </main>

      {modal && <EntryModal form={form} setForm={setForm} categories={categories} onClose={() => setModal(false)} onSave={saveEntry} busy={busy} editing={Boolean(editing)}/>}
      {csvPreview && <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setCsvPreview(null)}><div className="dialog import-dialog"><button className="modal-close" onClick={() => setCsvPreview(null)}><X/></button><div className="eyebrow">ИМПОРТ CSV</div><h2>Проверим записи?</h2><p>Будет добавлено записей: <strong>{csvPreview.length}</strong>. Категории из файла будут созданы автоматически, если их ещё нет.</p><div className="preview-list">{csvPreview.slice(0, 5).map((r, i) => <div key={i}><span className="type-pill">{TYPES.find(t => t.id === r.entry_type)?.label}</span><strong>{r.serbian || r.title || r.notes.slice(0, 40)}</strong><small>{r.translation}</small></div>)}</div>{csvPreview.length > 5 && <p className="muted">И ещё {csvPreview.length - 5} записей…</p>}<div className="modal-actions"><button className="secondary-button" onClick={() => setCsvPreview(null)}>Отмена</button><button className="primary-button" onClick={confirmImport} disabled={busy}>{busy ? "Импортирую…" : "Импортировать"}</button></div></div></div>}
      {toast && <div className={`toast ${toast.type === "error" ? "toast-error" : "toast-success"}`} role="status" aria-live="polite">{toast.type === "error" ? <AlertCircle size={16}/> : <Check size={16} />}{toast.message}</div>}
    </div>
    );
}

function EntryCard({ entry, categories, onEdit, onDelete, onToggleFavorite, favoriteBusy }) {
  const type = TYPES.find(t => t.id === entry.entry_type) || TYPES[0];
  const Icon = type.icon;
  const assigned = categories.filter(c => entry.categoryIds?.includes(c.id));
  return <article className="entry-card">
    <div className="entry-type-icon"><Icon size={18}/></div>
    <div className="entry-body">
      <div className="entry-meta"><span className={`type-label ${entry.entry_type}`}>{type.label}</span>{entry.part_of_speech && <span className="part-label">{entry.part_of_speech}</span>}<span className="entry-date">{new Date(entry.updated_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</span></div>
      <h3>{entry.serbian || entry.title || (entry.entry_type === "note" ? "Заметка" : "Без заголовка")}</h3>
      {entry.translation && <p className="entry-translation">{entry.translation}</p>}
      {entry.title && entry.serbian && <p className="entry-title-extra">{entry.title}</p>}
      {entry.notes && <p className="entry-notes">{entry.notes}</p>}
      {entry.examples && <div className="example-box"><span>ПРИМЕР / КОНТЕКСТ</span><p>{entry.examples}</p></div>}
      {assigned.length > 0 && <div className="entry-tags">{assigned.map(c => <span key={c.id}><Tag size={11}/>{c.name}</span>)}</div>}
    </div>
   <div className="entry-actions">
  <button
    className={`tiny-icon favorite-toggle ${entry.is_favorite ? "is-favorite" : ""}`}
    onClick={onToggleFavorite}
    disabled={favoriteBusy}
    title={entry.is_favorite ? "Убрать из избранного" : "Добавить в избранное"}
    aria-label={entry.is_favorite ? "Убрать из избранного" : "Добавить в избранное"}
  >
    <Star size={16} fill={entry.is_favorite ? "currentColor" : "none"} />
  </button>
  <button className="tiny-icon" onClick={onEdit} title="Редактировать">
    <Pencil size={15}/>
  </button>
  <button className="tiny-icon danger-hover" onClick={onDelete} title="Удалить">
    <Trash2 size={15}/>
  </button>
</div>
  </article>;
}

function EntryModal({ form, setForm, categories, onClose, onSave, busy, editing }) {
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const type = TYPES.find(t => t.id === form.entry_type);
  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}><div className="dialog entry-dialog">
    <button className="modal-close" onClick={onClose}><X/></button>
    <div className="eyebrow">{editing ? "РЕДАКТИРОВАНИЕ" : "НОВАЯ ЗАПИСЬ"}</div><h2>{editing ? "Изменить запись" : "Добавить в тетрадь"}</h2><p className="dialog-intro">Необязательно заполнять всё — сохрани столько, сколько нужно.</p>
    <form onSubmit={onSave}>
      <div className="type-picker">{TYPES.map(t => { const Icon = t.icon; return <button type="button" key={t.id} className={form.entry_type === t.id ? "chosen" : ""} onClick={() => set("entry_type", t.id)}><Icon size={17}/>{t.label}</button>; })}</div>
      {form.entry_type === "note" ? <label>Заголовок заметки <input value={form.title} onChange={e => set("title", e.target.value)} placeholder="Например, употребление trebati"/></label> : <>
<label>
  {form.entry_type === "expression" ? "Выражение / предложение" : "Сербское слово"}
  <input
    autoFocus
    value={form.serbian}
    onChange={e => set("serbian", e.target.value)}
    placeholder={form.entry_type === "expression" ? "nema veze" : "zaboraviti"}
  />
</label>

<label>
  Перевод
  <input
    value={form.translation}
    onChange={e => set("translation", e.target.value)}
    placeholder={form.entry_type === "expression" ? "ничего страшного" : "забыть"}
  />
</label>
        {form.entry_type === "word" && <label>Часть речи <input value={form.part_of_speech} onChange={e => set("part_of_speech", e.target.value)} placeholder="глагол, существительное…"/></label>}
        {form.entry_type === "expression" && <label>Краткое название (необязательно) <input value={form.title} onChange={e => set("title", e.target.value)} placeholder="Для удобства поиска"/></label>}
      </>}
      <label>Пояснение / заметки <textarea rows="3" value={form.notes} onChange={e => set("notes", e.target.value)} placeholder="Контекст, исключения, подсказки преподавателя…"/></label>
      {form.entry_type !== "note" && <label>Пример / контекст <textarea rows="2" value={form.examples} onChange={e => set("examples", e.target.value)} placeholder="Пример употребления или целое предложение…"/></label>}
      <div className="category-select"><div className="field-label">Категории <span>необязательно</span></div>{categories.length ? <div className="category-chips">{categories.map(c => <button type="button" key={c.id} className={form.categoryIds.includes(c.id) ? "selected" : ""} onClick={() => set("categoryIds", form.categoryIds.includes(c.id) ? form.categoryIds.filter(id => id !== c.id) : [...form.categoryIds, c.id])}><span className="category-dot"/>{c.name}{form.categoryIds.includes(c.id) && <Check size={13}/>}</button>)}</div> : <p className="muted">Категорий пока нет — можешь создать их в боковом меню.</p>}</div>
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Отмена</button><button className="primary-button" disabled={busy}>{busy ? "Сохраняю…" : editing ? "Сохранить изменения" : "Сохранить запись"}</button></div>
    </form>
  </div></div>;
}

function SetupScreen() {
  return <div className="setup-page"><div className="setup-card"><div className="brand-lockup"><div className="brand-mark"><BookOpen/></div><div><div className="brand-name">Moj Rečnik</div><div className="brand-subtitle">твоя тетрадь сербского</div></div></div><span className="eyebrow">ПЕРВЫЙ ЗАПУСК</span><h1>Осталось подключить облако</h1><p>Проект готов к настройке. Чтобы записи сохранялись и синхронизировались между устройствами, подключи свой проект Supabase.</p><ol><li>Создай проект на <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com</a>.</li><li>В SQL Editor выполни файл <code>supabase/schema.sql</code> из архива.</li><li>Скопируй Project URL и publishable (или anon) key в файл <code>.env</code> по образцу <code>.env.example</code>.</li><li>Перезапусти приложение командой <code>npm run dev</code>.</li></ol><div className="setup-note"><AlertCircle size={17}/>Не используй secret/service_role key во фронтенде. Для приложения нужен только publishable/anon key.</div></div></div>;
}

export default App;