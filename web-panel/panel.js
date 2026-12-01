"use strict";

(() => {
  const minimumRefreshSeconds = 5;
  const maximumRefreshSeconds = 3600;
  const displaySlots = [
    ["flow-pv-1", "Схема: СЕС 1 — потужність"],
    ["flow-ev-single", "Схема: EV — 1 фаза"],
    ["flow-ev-three", "Схема: EV — 3 фази"],
    ["flow-pv-2", "Схема: СЕС 2 — потужність"],
    ["flow-inverter", "Схема: Інвертор — потужність"],
    ["flow-grid", "Схема: Мережа — потужність"],
    ["flow-battery", "Схема: АКБ — потужність"],
    ["flow-home", "Схема: Дім — потужність"],
    ["solar-voltage-1", "СЕС: Напруга 1"],
    ["solar-current-1", "СЕС: Струм 1"],
    ["solar-voltage-2", "СЕС: Напруга 2"],
    ["solar-current-2", "СЕС: Струм 2"],
    ["battery-voltage", "АКБ: Напруга"],
    ["battery-current", "АКБ: Струм"],
    ["battery-charge", "АКБ: Заряд"],
    ["battery-temperature", "АКБ: Температура"],
    ["external-grid-voltage", "Зовн. мережа: Напруга"],
    ["external-grid-current", "Зовн. мережа: Струм"],
    ["external-grid-month", "Зовн. мережа: За місяць"],
    ["external-grid-autonomy", "Зовн. мережа: Автономність"],
    ["home-grid-voltage", "Мережа будинку: Напруга"],
    ["home-grid-current", "Мережа будинку: Струм"],
    ["home-grid-load", "Мережа будинку: Навантаження"],
  ];
  const defaultConfig = {
    cloudDeviceId: "",
    refreshSeconds: 30,
    mappings: [],
  };

  function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function isValidConfig(config) {
    if (
      !isObject(config) ||
      typeof config.cloudDeviceId !== "string" ||
      !Number.isInteger(config.refreshSeconds) ||
      config.refreshSeconds < minimumRefreshSeconds ||
      config.refreshSeconds > maximumRefreshSeconds ||
      !Array.isArray(config.mappings) ||
      !config.mappings.every((mapping) =>
        isObject(mapping) &&
        typeof mapping.deviceName === "string" &&
        Array.isArray(mapping.metrics) &&
        mapping.metrics.every((metric) =>
          isObject(metric) &&
          typeof metric.label === "string" &&
          typeof metric.path === "string" &&
          typeof metric.unit === "string" &&
          (metric.target === undefined || typeof metric.target === "string"),
        ),
      )
    ) {
      return false;
    }
    return true;
  }

  async function requestConfig(method, config) {
    const options = {
      method,
      cache: "no-store",
      headers: { Accept: "application/json" },
    };
    if (config) {
      options.headers["Content-Type"] = "application/json";
      options.body = JSON.stringify(config);
    }

    let response;
    try {
      response = await fetch("./settings-api.php", options);
    } catch (error) {
      throw new Error(`Не вдалося зв’язатися із сервером налаштувань: ${error.message}`);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("Сервер налаштувань повернув некоректний JSON.");
    }
    if (!response.ok) {
      throw new Error(
        isObject(data) && typeof data.error === "string"
          ? data.error
          : `Помилка сервера налаштувань: HTTP ${response.status}.`,
      );
    }

    if (method === "GET") {
      if (!isObject(data) || typeof data.configured !== "boolean" || !isValidConfig(data.settings)) {
        throw new Error("Сервер повернув налаштування неправильного формату.");
      }
      return data.settings;
    }
  }

  const loadConfig = () => requestConfig("GET");
  const saveConfig = (config) => requestConfig("PUT", config);

  function showMessage(element, message, kind) {
    if (!element) {
      return;
    }
    element.textContent = message;
    element.className = `form-message${kind ? ` ${kind}` : ""}`;
  }

  function setConnectionStatus(message, kind) {
    const status = document.getElementById("connection-status");
    if (!status) {
      return;
    }
    status.textContent = message;
    status.className = `pill${kind ? ` ${kind}` : ""}`;
  }

  async function fetchSnapshot(cloudDeviceId) {
    const url = `./read_proxy.php?device=${encodeURIComponent(cloudDeviceId)}`;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    let response;
    try {
      response = await fetch(url, {
        method: "GET",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("Час очікування відповіді вичерпано.");
      }
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error("Сервер повернув некоректний JSON.");
    }
    if (!response.ok) {
      throw new Error(
        isObject(data) && typeof data.error === "string"
          ? data.error
          : `Помилка запиту: HTTP ${response.status}.`,
      );
    }
    if (!isObject(data) || !Array.isArray(data.devices)) {
      throw new Error("Очікувався JSON-знімок із масивом devices. Перевірте формат даних у хмарі.");
    }
    return { data, response };
  }

  function resolvePath(root, path) {
    const parts = path.split(".");
    let value = root;
    for (const part of parts) {
      if (!part || value === null || value === undefined) {
        return undefined;
      }
      const key = /^\d+$/.test(part) ? Number(part) : part;
      if (
        (typeof value !== "object" && typeof value !== "string") ||
        !Object.prototype.hasOwnProperty.call(Object(value), key)
      ) {
        return undefined;
      }
      value = value[key];
    }
    return value;
  }

  function formatValue(value) {
    if (value === null || value === undefined) {
      return "—";
    }
    if (typeof value === "boolean") {
      return value ? "Так" : "Ні";
    }
    if (typeof value === "number") {
      return new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 4 }).format(value);
    }
    if (typeof value === "string") {
      return value;
    }
    return JSON.stringify(value);
  }

  function setSlotValue(target, value, unit) {
    const element = document.getElementById(target);
    if (!element) {
      return;
    }
    const formattedValue = formatValue(value);
    element.textContent = unit && formattedValue !== "—"
      ? `${formattedValue} ${unit}`
      : formattedValue;
  }

  function renderSnapshot(records, mappings) {
    for (const [target] of displaySlots) {
      setSlotValue(target, undefined, "");
    }

    let deviceErrors = 0;
    for (const record of records) {
      const mapping = mappings.find((item) => item.deviceName === record.device);
      if (!mapping) {
        continue;
      }
      if (typeof record.error === "string") {
        deviceErrors++;
        continue;
      }
      for (const metric of mapping.metrics) {
        if (metric.target) {
          setSlotValue(metric.target, resolvePath(record, metric.path), metric.unit);
        }
      }
    }
    return deviceErrors;
  }

  function updateTimestamp(response, refreshSeconds) {
    const updated = document.getElementById("last-updated");
    const rawTimestamp = response.headers.get("X-File-Modified-At");
    const date = rawTimestamp ? new Date(rawTimestamp) : null;
    if (!date || Number.isNaN(date.getTime())) {
      updated.textContent = "Час оновлення невідомий";
      setConnectionStatus("Дані отримано", "ok");
      return;
    }

    updated.textContent = `Оновлено ${new Intl.DateTimeFormat("uk-UA", {
      dateStyle: "short",
      timeStyle: "medium",
    }).format(date)}`;
    const staleAfterMs = Math.max(refreshSeconds * 2, 120) * 1000;
    if (Date.now() - date.getTime() > staleAfterMs) {
      setConnectionStatus("Дані застаріли", "warn");
    } else {
      setConnectionStatus("Онлайн", "ok");
    }
  }

  async function setupOverview() {
    const message = document.getElementById("dashboard-message");
    let config;
    try {
      config = await loadConfig();
    } catch (error) {
      message.textContent = error.message;
      setConnectionStatus("Помилка налаштувань", "error");
      return;
    }

    if (!config.cloudDeviceId) {
      setConnectionStatus("Очікує налаштування", "warn");
      return;
    }

    message.hidden = true;
    const refresh = async () => {
      try {
        const { data, response } = await fetchSnapshot(config.cloudDeviceId);
        if (!data.devices.every(isObject)) {
          throw new Error("Масив devices містить елементи неправильного формату.");
        }
        const deviceErrors = renderSnapshot(data.devices, config.mappings);
        if (data.devices.length === 0) {
          message.textContent = "У знімку поки немає пристроїв.";
          message.hidden = false;
          setConnectionStatus("Дані відсутні", "warn");
        } else {
          message.hidden = true;
          updateTimestamp(response, config.refreshSeconds);
          if (deviceErrors > 0) {
            setConnectionStatus(`Помилка опитування: ${deviceErrors}`, "warn");
          }
        }
      } catch (error) {
        message.textContent = `Не вдалося отримати дані: ${error.message}`;
        message.hidden = false;
        setConnectionStatus("Помилка з’єднання", "error");
      } finally {
        window.setTimeout(refresh, config.refreshSeconds * 1000);
      }
    };
    refresh();
  }

  function createField(labelText, value, className, placeholder) {
    const label = document.createElement("label");
    label.className = "field";
    const text = document.createElement("span");
    text.textContent = labelText;
    const input = document.createElement("input");
    input.value = value || "";
    input.className = className;
    input.autocomplete = "off";
    input.placeholder = placeholder || "";
    label.append(text, input);
    return label;
  }

  function collectMappings() {
    return [...document.querySelectorAll(".mapping-card")].map((card) => ({
      deviceName: card.querySelector(".mapping-device-name").value.trim(),
      metrics: [...card.querySelectorAll(".metric-edit-row")].map((row) => ({
        label: row.querySelector(".metric-label").value.trim(),
        path: row.querySelector(".metric-path").value.trim(),
        unit: row.querySelector(".metric-unit").value.trim(),
        target: row.querySelector(".metric-target").value,
      })),
    }));
  }

  function renderMappings(mappings) {
    const list = document.getElementById("mapping-list");
    list.replaceChildren();
    mappings.forEach((mapping, deviceIndex) => {
      const card = document.createElement("section");
      card.className = "mapping-card";
      const header = document.createElement("div");
      header.className = "mapping-header";
      header.append(createField("JSON-поле device", mapping.deviceName, "mapping-device-name", "ім’я з TuyaStatusPoller"));
      const removeDevice = document.createElement("button");
      removeDevice.type = "button";
      removeDevice.className = "button danger";
      removeDevice.dataset.action = "remove-device";
      removeDevice.dataset.deviceIndex = String(deviceIndex);
      removeDevice.textContent = "Видалити пристрій";
      header.append(removeDevice);
      card.append(header);

      const metricEditor = document.createElement("div");
      metricEditor.className = "metric-editor";
      mapping.metrics.forEach((metric, metricIndex) => {
        const row = document.createElement("div");
        row.className = "metric-edit-row";
        row.append(
          createField("Підпис", metric.label, "metric-label", "Напруга"),
          createField("Шлях від об’єкта пристрою", metric.path, "metric-path", "status.dps.voltage_volts"),
          createField("Одиниця", metric.unit, "metric-unit", "V"),
        );
        const targetField = document.createElement("label");
        targetField.className = "field";
        const targetLabel = document.createElement("span");
        targetLabel.textContent = "Слот макета";
        const targetSelect = document.createElement("select");
        targetSelect.className = "metric-target";
        const emptyOption = document.createElement("option");
        emptyOption.value = "";
        emptyOption.textContent = "Не вибрано";
        targetSelect.append(emptyOption);
        for (const [target, title] of displaySlots) {
          const option = document.createElement("option");
          option.value = target;
          option.textContent = title;
          targetSelect.append(option);
        }
        targetSelect.value = metric.target || "";
        targetField.append(targetLabel, targetSelect);
        row.insertBefore(targetField, row.lastElementChild);
        const removeMetric = document.createElement("button");
        removeMetric.type = "button";
        removeMetric.className = "button danger";
        removeMetric.dataset.action = "remove-metric";
        removeMetric.dataset.deviceIndex = String(deviceIndex);
        removeMetric.dataset.metricIndex = String(metricIndex);
        removeMetric.textContent = "Видалити";
        row.append(removeMetric);
        metricEditor.append(row);
      });
      card.append(metricEditor);

      const actions = document.createElement("div");
      actions.className = "mapping-actions";
      const addMetric = document.createElement("button");
      addMetric.type = "button";
      addMetric.className = "button secondary";
      addMetric.dataset.action = "add-metric";
      addMetric.dataset.deviceIndex = String(deviceIndex);
      addMetric.textContent = "Додати показник";
      actions.append(addMetric);
      card.append(actions);
      list.append(card);
    });
  }

  function validateMappings(mappings) {
    const seenDeviceNames = new Set();
    const seenTargets = new Set();
    for (const mapping of mappings) {
      if (!mapping.deviceName) {
        return "Заповніть JSON-поле device для кожного пристрою.";
      }
      if (seenDeviceNames.has(mapping.deviceName)) {
        return `Пристрій «${mapping.deviceName}» додано більше одного разу.`;
      }
      seenDeviceNames.add(mapping.deviceName);
      for (const metric of mapping.metrics) {
        if (!metric.label || !metric.path || metric.path.split(".").some((part) => !part)) {
          return `Для пристрою «${mapping.deviceName}» заповніть підпис і коректний шлях кожного показника.`;
        }
        if (!metric.target || !displaySlots.some(([target]) => target === metric.target)) {
          return `Для показника «${metric.label}» виберіть слот макета.`;
        }
        if (seenTargets.has(metric.target)) {
          return `Слот «${displaySlots.find(([target]) => target === metric.target)[1]}» призначено кільком показникам.`;
        }
        seenTargets.add(metric.target);
      }
    }
    return "";
  }

  function renderDiscovery(data) {
    const results = document.getElementById("discovery-results");
    results.replaceChildren();
    if (data.devices.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Хмара повернула порожній список пристроїв.";
      results.append(empty);
      return;
    }
    for (const record of data.devices) {
      if (!isObject(record)) {
        continue;
      }
      const item = document.createElement("div");
      item.className = "discovery-card";
      const title = document.createElement("strong");
      title.textContent = record.device || "Пристрій без поля device";
      item.append(title);
      const fields = document.createElement("div");
      fields.className = "field-chip-list";
      if (isObject(record.status) && isObject(record.status.dps)) {
        for (const key of Object.keys(record.status.dps)) {
          const chip = document.createElement("span");
          chip.className = "field-chip";
          chip.textContent = `status.dps.${key}`;
          fields.append(chip);
        }
      } else if (typeof record.error === "string") {
        const error = document.createElement("span");
        error.className = "device-error";
        error.textContent = `Помилка опитування: ${record.error}`;
        fields.append(error);
      } else {
        const empty = document.createElement("span");
        empty.className = "muted";
        empty.textContent = "Поля status.dps відсутні.";
        fields.append(empty);
      }
      item.append(fields);
      results.append(item);
    }
  }

  async function setupSettings() {
    const form = document.getElementById("settings-form");
    const saveMessage = document.getElementById("save-message");
    const discoveryMessage = document.getElementById("discovery-message");
    let config;
    try {
      config = await loadConfig();
    } catch (error) {
      showMessage(saveMessage, error.message, "error");
      config = JSON.parse(JSON.stringify(defaultConfig));
    }

    document.getElementById("cloud-device-id").value = config.cloudDeviceId;
    document.getElementById("refresh-seconds").value = config.refreshSeconds;
    renderMappings(config.mappings);

    document.getElementById("add-device").addEventListener("click", () => {
      const mappings = collectMappings();
      mappings.push({ deviceName: "", metrics: [] });
      renderMappings(mappings);
    });

    document.getElementById("mapping-list").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-action]");
      if (!button) {
        return;
      }
      const mappings = collectMappings();
      const deviceIndex = Number(button.dataset.deviceIndex);
      if (button.dataset.action === "remove-device") {
        mappings.splice(deviceIndex, 1);
      } else if (button.dataset.action === "add-metric") {
        mappings[deviceIndex].metrics.push({ label: "", path: "", unit: "" });
      } else if (button.dataset.action === "remove-metric") {
        mappings[deviceIndex].metrics.splice(Number(button.dataset.metricIndex), 1);
      }
      renderMappings(mappings);
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const cloudDeviceId = document.getElementById("cloud-device-id").value.trim();
      const refreshSeconds = Number(document.getElementById("refresh-seconds").value);
      const mappings = collectMappings();
      if (cloudDeviceId && !/^[a-zA-Z0-9_-]{1,64}$/.test(cloudDeviceId)) {
        showMessage(saveMessage, "Cloud device ID має містити 1–64 латинських літер, цифр, дефісів або підкреслень.", "error");
        return;
      }
      if (!Number.isInteger(refreshSeconds) || refreshSeconds < minimumRefreshSeconds || refreshSeconds > maximumRefreshSeconds) {
        showMessage(saveMessage, `Інтервал має бути від ${minimumRefreshSeconds} до ${maximumRefreshSeconds} секунд.`, "error");
        return;
      }
      const mappingError = validateMappings(mappings);
      if (mappingError) {
        showMessage(saveMessage, mappingError, "error");
        return;
      }
      try {
        await saveConfig({ cloudDeviceId, refreshSeconds, mappings });
        showMessage(saveMessage, "Налаштування збережено на сервері.", "success");
      } catch (error) {
        showMessage(saveMessage, `Не вдалося зберегти налаштування: ${error.message}`, "error");
      }
    });

    document.getElementById("discover-button").addEventListener("click", async () => {
      const cloudDeviceId = document.getElementById("cloud-device-id").value.trim();
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cloudDeviceId)) {
        showMessage(discoveryMessage, "Спочатку введіть коректний Cloud device ID.", "error");
        return;
      }
      showMessage(discoveryMessage, "Перевіряю підключення…");
      try {
        const { data } = await fetchSnapshot(cloudDeviceId);
        renderDiscovery(data);
        showMessage(discoveryMessage, "Дані отримано. Шляхи полів показані нижче.", "success");
      } catch (error) {
        showMessage(discoveryMessage, `Не вдалося отримати дані: ${error.message}`, "error");
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.dataset.page === "overview") {
      setupOverview();
    } else if (document.body.dataset.page === "settings") {
      setupSettings();
    }
  });
})();
