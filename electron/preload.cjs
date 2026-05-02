const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("pipelineDesktop", {
  platform: "windows"
});
