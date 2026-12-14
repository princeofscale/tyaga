import assert from "node:assert/strict";
import { test } from "node:test";
import { exportDeviceFile, type BackupFilePlugin } from "../src/device/backupFile";
import { saveBackupFile } from "../src/lib/saveFile";

type IO = NonNullable<Parameters<typeof exportDeviceFile>[4]>;
const name = "Тяга 2026-12-14.json";
const body = "x".repeat(65535) + "🏋️" + "ю".repeat(145000);

function mock() {
  const blocks: string[] = [];
  const paths = new Set<string>();
  const calls: string[] = [];
  const io: IO = {
    files: {
      async writeFile({ path, data }) {
        calls.push("write");
        paths.add(path);
        blocks.push(String(data));
        return { uri: `file:///${path}` };
      },
      async appendFile({ path, data }) {
        assert.ok(paths.has(path));
        calls.push("append");
        blocks.push(data);
      },
      async deleteFile({ path }) {
        assert.ok(paths.has(path));
        calls.push("delete");
      },
    },
    share: { async share({ files }) {
      assert.equal(files?.length, 1);
      calls.push("share");
      return { activityType: "test.recipient" };
    } },
  };
  const plugin: BackupFilePlugin = {
    async begin(options) {
      calls.push("begin");
      assert.equal(options.name, name);
      assert.equal(options.length, body.length);
      return { id: "test", status: "ready" };
    },
    async append({ id, text, offset }) {
      assert.equal(id, "test");
      assert.equal(offset, blocks.join("").length);
      calls.push("chunk");
      blocks.push(text);
    },
    async save({ id }) { assert.equal(id, "test"); calls.push("verify"); return { status: "verified" }; },
    async abort({ id }) { assert.equal(id, "test"); calls.push("abort"); },
  };
  return { calls, blocks, paths, plugin, io };
}

function validTransfer(blocks: string[]) {
  assert.ok(blocks.length > 1);
  assert.ok(blocks.every(part => part.length <= 65536));
  assert.equal(Buffer.concat(blocks.map(part => Buffer.from(part, "utf8"))).toString("utf8"), body);
}

test("Android SAF: порции UTF-8 по порядку, без временных путей или вызова Share", async () => {
  const { calls, blocks, plugin, io } = mock();
  assert.equal(await exportDeviceFile(name, body, "save", plugin, io), "verified");
  validTransfer(blocks);
  assert.deepEqual(calls, ["begin", ...blocks.map(() => "chunk"), "verify"]);
});

test("Отмена SAF и ошибка провайдера не переключают на передачу данных другому приложению", async () => {
  const { plugin, io, calls } = mock();
  plugin.begin = async () => ({ status: "cancelled" });
  assert.equal(await exportDeviceFile(name, body, "save", plugin, io), "cancelled");
  plugin.begin = async () => { throw new Error("picker unavailable"); };
  await assert.rejects(exportDeviceFile(name, body, "save", plugin, io), /picker unavailable/);
  assert.deepEqual(calls, []);
});

test("При сбое записи или SHA-256 завершаем сессию, не показываем успех", async () => {
  for (const phase of ["append", "save"] as const) {
    const { plugin, io, calls } = mock();
    plugin[phase] = async () => { throw new Error("provider error"); };
    await assert.rejects(exportDeviceFile(name, body, "save", plugin, io), /provider error/);
    assert.equal(calls.at(-1), "abort");
    assert.ok(!calls.includes("share"));
  }
});

test("Явный Share и старая сборка без SAF: разные URI, порции, без статуса verified", async () => {
  const { plugin, io, blocks, calls, paths } = mock();
  assert.equal(await exportDeviceFile(name, body, "save", null, io), "shared");
  validTransfer(blocks);
  assert.equal(await exportDeviceFile(name, "{}", "share", plugin, io), "shared");
  assert.equal(paths.size, 2);
  assert.equal(calls.filter(action => action === "share").length, 2);
  assert.ok(!calls.includes("begin") && !calls.includes("delete"));
});

test("Закрытый Share, пустой activityType и ошибка отправки — не успех", async () => {
  const { io, calls } = mock();
  io.share.share = async () => { throw new Error("Share canceled"); };
  assert.equal(await exportDeviceFile(name, "{}", "share", null, io), "cancelled");
  assert.equal(calls.at(-1), "delete");
  io.share.share = async () => ({ activityType: "" });
  assert.equal(await exportDeviceFile(name, "{}", "save", null, io), "cancelled");
  io.share.share = async () => { throw new Error("denied"); };
  await assert.rejects(exportDeviceFile(name, "{}", "share", null, io), /Не удалось передать файл/);
  assert.equal(calls.at(-1), "delete");
});

test("Небезопасный путь и пустое содержимое отклоняются до вызова плагинов", async () => {
  const { plugin, io, calls } = mock();
  for (const unsafe of ["../fake.json", "foo\\bar.json", "file:///x.json", "fake.apk", "a\u202e.json"]) {
    await assert.rejects(exportDeviceFile(unsafe, "{}", "share", null, io));
  }
  await assert.rejects(exportDeviceFile(name, "", "save", plugin, io));
  assert.deepEqual(calls, []);
});

test("Веб сообщает только о начале скачивания, а не о проверке внешней копии", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  let downloads = 0;
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement(tag: string) {
      assert.equal(tag, "a");
      return { download: "", click() { assert.equal(this.download, name); downloads++; } };
    },
  } });
  try {
    assert.equal(await saveBackupFile(name, "{}"), "download");
    assert.equal(await saveBackupFile(name, "{}", "share"), "download");
    assert.equal(downloads, 2);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
