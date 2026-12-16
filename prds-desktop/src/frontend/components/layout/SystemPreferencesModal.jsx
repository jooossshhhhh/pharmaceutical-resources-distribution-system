import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import {
  getDownloadPreferences,
  saveDownloadPreferences,
  pickDownloadFolder,
} from "../../services/downloadManager";
import {
  UI_SCALE_PRESETS,
  getSavedUiScale,
  applyUiScale,
  saveUiScale,
  getRecommendedScale,
} from "../../services/uiScaleService";
import { getAppVersion } from "../../../backend/services/updaterService";
import AppUpdateModal from "../common/AppUpdateModal";

export default function SystemPreferencesModal({ isOpen, onClose }) {
  const navigate = useNavigate();
  const [downloadPath, setDownloadPath] = useState("");
  const [notifyOnExport, setNotifyOnExport] = useState(true);
  const [isSaved, setIsSaved] = useState(false);
  const [isPickingFolder, setIsPickingFolder] = useState(false);
  const [showFolderModal, setShowFolderModal] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [appVersion, setAppVersion] = useState("1.2.1");

  const [initialScale, setInitialScale] = useState("medium");
  const [uiScale, setUiScale] = useState("medium");
  const [recommendedScale, setRecommendedScale] = useState("medium");

  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      const prefs = getDownloadPreferences();
      setDownloadPath(prefs.downloadPath || "Downloads\\PRDS_Exports");
      setNotifyOnExport(prefs.notifyOnExport ?? true);

      const currentScale = getSavedUiScale();
      setInitialScale(currentScale);
      setUiScale(currentScale);
      setRecommendedScale(getRecommendedScale());

      setIsSaved(false);
      setIsPickingFolder(false);
      setShowFolderModal(false);
      getAppVersion()
        .then((version) => {
          if (!cancelled) setAppVersion(version);
        })
        .catch(() => {});
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen]);

  const handleCancel = useCallback(() => {
    applyUiScale(initialScale);
    onClose();
  }, [initialScale, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (showFolderModal) {
        event.preventDefault();
        setShowFolderModal(false);
        return;
      }
      if (showUpdateModal) {
        event.preventDefault();
        setShowUpdateModal(false);
        return;
      }
      event.preventDefault();
      handleCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, showFolderModal, showUpdateModal, handleCancel]);

  if (!isOpen) return null;

  const handleBrowseFolder = async () => {
    setIsPickingFolder(true);
    try {
      const result = await pickDownloadFolder();
      if (!result) {
        return;
      }
      if (typeof result === "string") {
        setDownloadPath(result);
        return;
      }
      if (result.path) {
        setDownloadPath(result.path);
        return;
      }
      if (result.needsModal || result.error === "RESTRICTED") {
        setShowFolderModal(true);
        return;
      }
    } catch (err) {
      console.warn("Folder picker fallback:", err);
      setShowFolderModal(true);
    } finally {
      setIsPickingFolder(false);
    }
  };

  const handleScaleChange = (scaleId) => {
    setUiScale(scaleId);
    applyUiScale(scaleId);
  };

  const handleResetScale = () => {
    setUiScale("medium");
    applyUiScale("medium");
  };

  const handleSave = (e) => {
    e?.preventDefault();
    const cleanPath = downloadPath.trim() || "Downloads\\PRDS_Exports";
    saveDownloadPreferences({
      downloadPath: cleanPath,
      defaultFormat: "xlsx",
      notifyOnExport,
    });
    saveUiScale(uiScale);
    setInitialScale(uiScale);
    setDownloadPath(cleanPath);
    setIsSaved(true);
    setTimeout(() => {
      setIsSaved(false);
      onClose();
    }, 600);
  };

  const handleResetDefault = () => {
    setDownloadPath("Downloads\\PRDS_Exports");
  };

  const handleOpenFaqModule = () => {
    onClose?.();
    navigate("/faq");
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="system-preferences-title"
        className="prds-modal-root fixed inset-0 z-[9990] flex items-center justify-center bg-[radial-gradient(ellipse_at_center,_rgba(51,65,85,0.20)_0%,_rgba(30,41,59,0.32)_100%)] px-4 pt-14 pb-6 backdrop-blur-[1.5px] backdrop-saturate-[70%] transition-opacity"
      >
        <div className="prds-modal-panel-enter relative flex max-h-[calc(100vh-5rem)] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] shadow-[0_20px_25px_-5px_rgba(15,23,42,0.16),0_8px_10px_-6px_rgba(15,23,42,0.1),0_0_0_1px_rgba(15,23,42,0.08)]">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-[#CFDDE0] bg-[#E5EFF1]/45 px-6 py-4">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#CFDDE0] bg-[#E3EEF5] text-[#1F4A66] shadow-2xs">
                <SettingsGearIcon />
              </span>
              <div>
                <h2 id="system-preferences-title" className="text-base font-bold text-[#1B2B30]">
                  System Preferences
                </h2>
                <p className="text-xs font-medium text-[#5B7077]">
                  Desktop download path &amp; UI scale configuration
                </p>
              </div>
            </div>
          </div>

          {/* Form Body */}
          <form onSubmit={handleSave} className="prds-modal-scrollbar flex-1 space-y-5 overflow-y-auto p-6">
            {/* Download Path Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="pref-download-path" className="text-xs font-bold uppercase tracking-wider text-[#1B2B30]">
                  Default Download Path
                </label>
                <button
                  type="button"
                  onClick={handleResetDefault}
                  className="text-xs font-bold text-[#34769B] hover:text-[#1F4A66] hover:underline cursor-pointer"
                >
                  Reset to Default
                </button>
              </div>

              {/* Editable Input + Browse Button */}
              <div className="relative flex items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#5B7077]">
                  <FolderIcon />
                </div>
                <input
                  id="pref-download-path"
                  type="text"
                  value={downloadPath}
                  onChange={(e) => setDownloadPath(e.target.value)}
                  placeholder="Downloads\PRDS_Exports"
                  className="h-11 w-full rounded-xl border border-[#CFDDE0] bg-white pl-10 pr-24 text-xs font-bold text-[#1B2B30] outline-none transition focus:border-[#34769B] focus:ring-2 focus:ring-[#34769B]/20"
                />
                <button
                  type="button"
                  onClick={handleBrowseFolder}
                  disabled={isPickingFolder}
                  className="btn-secondary absolute inset-y-1.5 right-1.5 flex items-center gap-1.5 rounded-lg px-3 text-xs font-bold text-[#1F4A66] shadow-2xs hover:border-[#34769B]/50 hover:bg-[#E3EEF5]/60 transition cursor-pointer disabled:opacity-50"
                >
                  <FolderOpenMiniIcon />
                  {isPickingFolder ? "Opening..." : "Browse"}
                </button>
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[10px] font-bold text-[#5B7077] uppercase tracking-wider">Presets:</span>
                {[
                  { label: "Downloads\\PRDS_Exports", badge: "Default" },
                  { label: "Documents\\PRDS_Exports", badge: null },
                  { label: "Desktop\\PRDS_Exports", badge: null },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setDownloadPath(item.label)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition cursor-pointer ${
                      downloadPath === item.label
                        ? "border-[#34769B] bg-[#E3EEF5] text-[#1F4A66] font-bold"
                        : "border-[#CFDDE0] bg-white text-[#5B7077] font-medium hover:bg-[#E5EFF1]/60 hover:text-[#1B2B30]"
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.badge && (
                      <span className="rounded bg-[#34769B]/15 px-1 text-[9px] font-bold text-[#1F4A66]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between text-[11px] font-medium text-[#5B7077]">
                <span>Type any path or click <strong className="text-[#1F4A66]">Browse</strong> to select a folder.</span>
                <button
                  type="button"
                  onClick={() => setShowFolderModal(true)}
                  className="text-[#34769B] hover:text-[#1F4A66] hover:underline cursor-pointer font-bold inline-flex items-center gap-1"
                >
                  <InfoIcon />
                  Folder Guide
                </button>
              </div>
            </div>

            {/* Display & Interface Scale Section */}
            <div className="space-y-2.5 pt-3 border-t border-[#CFDDE0]/80">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-[#1B2B30]">
                    Display &amp; Interface Scale
                  </label>
                  {recommendedScale && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#34769B]/20 bg-[#E3EEF5] px-2 py-0.5 text-[10px] font-bold text-[#1F4A66]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#34769B]"></span>
                      Recommended: {UI_SCALE_PRESETS.find((p) => p.id === recommendedScale)?.label}
                    </span>
                  )}
                </div>
                {uiScale !== "medium" && (
                  <button
                    type="button"
                    onClick={handleResetScale}
                    className="text-xs font-bold text-[#34769B] hover:text-[#1F4A66] hover:underline cursor-pointer"
                  >
                    Reset to Standard
                  </button>
                )}
              </div>

              {/* 4 Scale Cards */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {UI_SCALE_PRESETS.map((preset) => {
                  const isSelected = uiScale === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleScaleChange(preset.id)}
                      className={`group relative flex flex-col items-center justify-between rounded-xl border p-2.5 text-center transition cursor-pointer ${
                        isSelected
                          ? "border-[#34769B] bg-[#E3EEF5]/70 ring-2 ring-[#34769B]/20 shadow-xs"
                          : "border-[#CFDDE0] bg-white hover:border-[#34769B]/50 hover:bg-[#F9FBFB] text-[#5B7077]"
                      }`}
                    >
                      <div className="flex h-6 w-full items-center justify-center">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                            isSelected
                              ? "bg-[#34769B] text-white"
                              : "bg-[#E5EFF1] text-[#5B7077] group-hover:bg-[#CFDDE0]/70"
                          }`}
                        >
                          {preset.percent}
                        </span>
                      </div>
                      <div className="mt-1 space-y-0.5">
                        <p className={`text-xs font-bold ${isSelected ? "text-[#1F4A66]" : "text-[#1B2B30]"}`}>
                          {preset.label}
                        </p>
                        <p className="text-[10px] font-medium text-[#5B7077]">
                          {preset.sublabel}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] font-medium text-[#5B7077]">
                <span>
                  {UI_SCALE_PRESETS.find((p) => p.id === uiScale)?.description || "Adapts overall interface sizing"}
                </span>
                <span className="rounded-full bg-[#E2F3EC] px-2 py-0.5 text-[10px] font-bold text-[#226048] uppercase tracking-wider">
                  Live Preview
                </span>
              </div>
            </div>

            {/* Export Notifications */}
            <div className="pt-2 border-t border-[#CFDDE0]/80">
              <label className="flex cursor-pointer items-center justify-between rounded-xl p-2 hover:bg-[#E5EFF1]/50 transition">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#1B2B30]">Notification on Export</p>
                  <p className="text-[11px] font-medium text-[#5B7077]">
                    Show the Downloads indicator and alert when a file finishes exporting
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={notifyOnExport}
                  onChange={(e) => setNotifyOnExport(e.target.checked)}
                  className="h-4 w-4 rounded border-[#CFDDE0] accent-[#34769B] cursor-pointer focus:ring-[#34769B]"
                />
              </label>
            </div>

            {/* Help Center & System FAQ Section */}
            <div className="pt-2 border-t border-[#CFDDE0]/80">
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#CFDDE0] bg-white p-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#34769B]/20 bg-[#E3EEF5] text-[#1F4A66] shadow-2xs">
                    <HelpCircle className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#1B2B30]">
                      Help Center, Tutorials &amp; FAQ
                    </p>
                    <p className="text-[11px] font-medium text-[#5B7077]">
                      Detailed guides for every module, rules &amp; keyword search
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleOpenFaqModule}
                  className="flex h-8.5 shrink-0 items-center gap-1.5 rounded-xl border border-[#34769B]/30 bg-[#E3EEF5] px-3 text-xs font-bold text-[#1F4A66] shadow-2xs hover:bg-[#34769B] hover:text-white hover:border-[#34769B] transition cursor-pointer"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  Open FAQ
                </button>
              </div>
            </div>

            {/* Software Updates Section */}
            <div className="pt-2 border-t border-[#CFDDE0]/80">
              <div className="flex items-center justify-between rounded-2xl border border-[#CFDDE0] bg-white p-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#4C9F80]/25 bg-[#E2F3EC] text-[#226048] shadow-2xs">
                    <PackageIcon />
                  </span>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-bold text-[#1B2B30]">PRDS Naga Desktop</p>
                      <span className="rounded-md bg-[#E2F3EC] px-1.5 py-0.5 text-[9px] font-bold text-[#226048]">
                        v{appVersion}
                      </span>
                    </div>
                    <p className="text-[11px] font-medium text-[#5B7077]">
                      Official release channel
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUpdateModal(true)}
                  className="btn-secondary flex h-8.5 items-center gap-1.5 rounded-xl px-3 text-xs font-bold text-[#1F4A66] shadow-2xs hover:bg-[#E3EEF5]/60 hover:border-[#34769B]/50 transition cursor-pointer"
                >
                  <RefreshIcon />
                  Check for Updates
                </button>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex shrink-0 items-center justify-end gap-3 pt-3 border-t border-[#CFDDE0]">
              <button
                type="button"
                onClick={handleCancel}
                className="btn-secondary h-9 rounded-xl px-4 text-xs font-bold transition cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                className={`flex h-9 items-center gap-2 rounded-xl px-5 text-xs font-bold text-white shadow-sm transition cursor-pointer ${
                  isSaved
                    ? "border border-[#226048] bg-[#4C9F80]"
                    : "btn-primary"
                }`}
              >
                {isSaved ? (
                  <>
                    <CheckIcon />
                    Saved!
                  </>
                ) : (
                  "Save Preferences"
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Software Update Modal */}
      <AppUpdateModal
        isOpen={showUpdateModal}
        onClose={() => setShowUpdateModal(false)}
        initialCheck={true}
      />

      {/* System Popup Modal for Restricted System Folders */}
      {showFolderModal && (
        <FolderRestrictedSystemModal
          currentPath={downloadPath}
          onSelectPath={(path) => {
            setDownloadPath(path);
            setShowFolderModal(false);
          }}
          onClose={() => setShowFolderModal(false)}
        />
      )}
    </>
  );
}

/**
 * System Popup Modal: Replaces raw Chromium native desktop error
 * with a polished, readable PRDS system dialog.
 */
function FolderRestrictedSystemModal({ currentPath, onSelectPath, onClose }) {
  const [customPath, setCustomPath] = useState(currentPath || "Downloads\\PRDS_Exports");

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="folder-notice-title"
      className="fixed inset-0 z-[9995] flex items-center justify-center bg-[radial-gradient(ellipse_at_center,_rgba(51,65,85,0.20)_0%,_rgba(30,41,59,0.32)_100%)] px-4 pt-14 pb-6 backdrop-blur-[1.5px] backdrop-saturate-[70%] transition-opacity"
    >
      <div className="prds-modal-panel-enter prds-modal-scrollbar relative w-full max-w-[500px] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-2xl border border-[#CFDDE0] bg-[#F9FBFB] p-6 shadow-2xl space-y-4">
        {/* Header Badge */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D9826B]/30 bg-[#FBE9E3] text-[#8F3F2B]">
              <ShieldAlertIcon />
            </span>
            <div>
              <h3 id="folder-notice-title" className="text-base font-bold text-[#1B2B30]">
                Can&apos;t open this folder directly
              </h3>
              <p className="text-xs font-medium text-[#5B7077]">
                Windows &amp; Web Security Restriction
              </p>
            </div>
          </div>
        </div>

        {/* Message Box mirroring the exact error */}
        <div className="rounded-xl border border-[#D9826B]/30 bg-[#FBE9E3]/70 p-3.5 text-xs text-[#8F3F2B] space-y-2">
          <p className="font-bold flex items-center gap-1.5">
            <InfoIcon />
            <span>Root Downloads folder contains protected system files</span>
          </p>
          <p className="text-[11px] leading-relaxed text-[#8F3F2B]/90">
            Windows and web runtime security restrict direct selection of the root <strong>Downloads</strong> directory. To ensure safe file exports without OS permission errors, PRDS saves files inside an organized subfolder.
          </p>
          <p className="text-[11px] leading-relaxed text-[#8F3F2B] font-medium">
            <strong>Choose a designated subfolder below</strong> or type your desired folder path:
          </p>
        </div>

        {/* Recommended 1-Click Subfolders */}
        <div className="space-y-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-[#1B2B30]">
            Select Recommended Folder:
          </label>
          <div className="space-y-1.5">
            {[
              {
                path: "Downloads\\PRDS_Exports",
                title: "Downloads\\PRDS_Exports",
                desc: "Recommended — automatically keeps all PRDS exports safe in your Downloads",
                recommended: true,
              },
              {
                path: "Documents\\PRDS_Exports",
                title: "Documents\\PRDS_Exports",
                desc: "Stores exports inside your personal Documents folder",
                recommended: false,
              },
              {
                path: "Desktop\\PRDS_Exports",
                title: "Desktop\\PRDS_Exports",
                desc: "Saves files directly to your Desktop",
                recommended: false,
              },
            ].map((option) => (
              <button
                key={option.path}
                type="button"
                onClick={() => setCustomPath(option.path)}
                className={`w-full flex items-center justify-between rounded-xl border p-2.5 text-left transition cursor-pointer ${
                  customPath === option.path
                    ? "border-[#34769B] bg-[#E3EEF5]/70 text-[#1F4A66] ring-1 ring-[#34769B]/25"
                    : "border-[#CFDDE0] bg-white hover:bg-[#E5EFF1]/50 hover:border-[#34769B]/50"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <FolderIcon />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-[#1B2B30]">{option.title}</span>
                      {option.recommended && (
                        <span className="rounded bg-[#E2F3EC] px-1.5 py-0.2 text-[9px] font-bold text-[#226048]">
                          Recommended
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[#5B7077]">{option.desc}</p>
                  </div>
                </div>
                <span className={`text-xs font-bold ${customPath === option.path ? "text-[#1F4A66]" : "text-[#5B7077]"}`}>
                  {customPath === option.path ? "Selected" : "Select"}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Or Type Custom Path */}
        <div className="space-y-1.5 pt-1">
          <label htmlFor="custom-folder-input" className="text-[11px] font-bold uppercase tracking-wider text-[#1B2B30]">
            Or enter custom folder path:
          </label>
          <div className="flex items-center gap-2">
            <input
              id="custom-folder-input"
              type="text"
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder="e.g. D:\PRDS_Exports"
              className="h-9 flex-1 rounded-lg border border-[#CFDDE0] bg-white px-3 text-xs font-bold text-[#1B2B30] outline-none focus:border-[#34769B] focus:ring-2 focus:ring-[#34769B]/20"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between pt-3 border-t border-[#CFDDE0]">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary h-9 rounded-xl px-4 text-xs font-bold transition cursor-pointer"
          >
            Close
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectPath("Downloads\\PRDS_Exports")}
              className="h-9 rounded-xl border border-[#34769B]/30 bg-[#E3EEF5] px-3.5 text-xs font-bold text-[#1F4A66] hover:bg-[#34769B] hover:text-white transition cursor-pointer"
            >
              Use Default
            </button>
            <button
              type="button"
              onClick={() => onSelectPath(customPath)}
              className="btn-primary h-9 rounded-xl px-4 text-xs font-bold text-white shadow-sm transition cursor-pointer"
            >
              Apply Folder
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingsGearIcon() {
  return (
    <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 8 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" viewBox="0 0 24 24">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function FolderOpenMiniIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

function ShieldAlertIcon() {
  return (
    <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

function PackageIcon() {
  return (
    <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="m16.5 9.4-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
      <polyline points="3.29 7 12 12 20.71 7" />
      <line x1="12" y1="22" x2="12" y2="12" />
    </svg>
  );
}

function RefreshIcon() {
  return (
    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 21h5v-5" />
    </svg>
  );
}
