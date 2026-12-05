import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  componentPath,
  removeArea,
  spotValues,
  type Recipe,
  type RecipeValues,
} from "@lopsy/photos-core/library/recipe";
import { ControlGroup } from "../ControlGroup/ControlGroup";
import { CurvesGroup } from "../CurvesGroup/CurvesGroup";
import { ColorCurvesGroup } from "../ColorCurvesGroup/ColorCurvesGroup";
import { TabbedGroup } from "../TabbedGroup/TabbedGroup";
import {
  type PanelGroupId,
  PROFILE_AMOUNT_CONTROL,
  applyChanges,
  bwMixChanges,
  changeLabel,
  groupResetChanges,
  lensProfileChanges,
  sliderChanges,
  toneChanges,
  type ControlDef,
  type GroupDef,
  type PanelSection,
} from "../edit-controls";
import type { DevelopProfile } from "../../engine/profiles";
import { lensDataState } from "../../engine/lens";
import type { AutoMode } from "../../engine/perspective-auto";
import { Histogram } from "../Histogram/Histogram";
import { PanelBand } from "../PanelBand/PanelBand";
import { SegmentedTabs } from "@lopsy/ui/SegmentedTabs";
import { useTabs } from "@lopsy/ui/use-tabs";
import { PANEL_VIEWS, panelViewTitle } from "../right-column";
import {
  inUseCount,
  isToolInUse,
  panelGroupOf,
  resetAllChanges,
  toolsOf,
} from "../panel-groups";
import { starredKey, starredTools, type StarredTool } from "../stars";
import type { ToolHeading } from "../EditSection/EditSection";
import { PANEL_VIEW_ICONS } from "./panel-icons";
import { WhiteBalanceMenu } from "../WhiteBalanceMenu/WhiteBalanceMenu";
import { LensProfileSwitch } from "../LensProfileSwitch/LensProfileSwitch";
import { FringePickButton } from "../FringePickButton/FringePickButton";
import { MaskPanel } from "../MaskPanel/MaskPanel";
import { SpotPanel } from "../SpotPanel/SpotPanel";
import { ProfileMenu } from "../ProfileMenu/ProfileMenu";
import { importCameraProfile } from "../camera-profile-import";
import {
  PERSPECTIVE_DISPLAYS,
  PERSPECTIVE_GROUP,
  perspectiveChangeLabel,
  perspectiveNotes,
  perspectiveSliderChanges,
  perspectiveValues,
} from "../perspective-controls";
import { AUTO_LABEL, solveAutoPerspective } from "../perspective-auto";
import { PerspectiveAutoMenu } from "../PerspectiveAutoMenu/PerspectiveAutoMenu";
import { TargetedAdjustButton } from "../TargetedAdjustButton/TargetedAdjustButton";
import { isGridPath } from "../straighten-grid";
import { effectiveFraming } from "../../engine/recipe-to-adjustments";
import type { HueField } from "../targeted-adjust";
import {
  targetedButtonHint,
  type TargetedSection,
} from "./use-targeted-adjust";
import { useMaskBrushSettings } from "./use-mask-brush";
import { useSpotSettings } from "./use-spot-tool";
import { useEditSession } from "./edit-context";
import { settledFrame } from "./settled-frame";
import styles from "./EditView.module.css";

/**
 * The panel open beside the rail (a drawer's cards on a phone): one group
 * of the Edit panel's tools under a band that names it, the masks, or the
 * spot fixes. On a wider window the histogram is the column's own band,
 * above the panel and the rail (EditView), and the profile leads Color; on
 * a phone they are the first card, and the Edit drawer has every tool.
 */
export function EditPanel() {
  const session = useEditSession();
  const {
    engine,
    saved,
    shown,
    facts,
    canEdit,
    isReady,
    isBefore,
    commit,
    draft,
    announcer,
    beginTask,
    hidden,
    photoInfo,
    masks,
    spots,
  } = session;
  const { announce, reportProblem } = announcer;
  const { setDraft, cancel: cancelDraft } = draft;
  const { cameraProfileStore, profileSignIn } = session.props;
  const isCropping = session.crop.rect !== null;
  const openPanel = session.panel.open;
  const view = session.panel.view;
  const isMobile = session.isMobile;
  const photoKind = useMemo(
    () => ({
      isRaw: photoInfo?.isRaw === true,
      isMonochrome: session.isMonochrome,
    }),
    [photoInfo?.isRaw, session.isMonochrome],
  );
  const bandId = useId();
  // A phone's Edit drawer: the views as tabs with words, over the cards of the one shown.
  const { tabProps, panelProps } = useTabs(
    PANEL_VIEWS,
    view,
    session.panel.showView,
  );
  // A group starts at its top, wherever the last one shown was scrolled to.
  const panelRef = session.refs.panel;
  useLayoutEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [view, openPanel, panelRef]);
  // The brushes' settings, as their panels set them.
  const brush = useMaskBrushSettings(masks.brush);
  const spotTool = useSpotSettings(spots.tool);

  // ---- sliders --------------------------------------------------------

  const handleSliderChange = useCallback(
    (control: ControlDef, value: number) =>
      setDraft(sliderChanges(control.path, value, facts)),
    [setDraft, facts],
  );

  // The history names the value the slider shows (the photo's default resolved), even when it is written unset.
  const { linger: lingerGrid, end: endGrid } = session.grid;
  const handleSliderCommit = useCallback(
    (control: ControlDef, value: number) => {
      commit(
        sliderChanges(control.path, value, facts),
        changeLabelOf(control, value),
      );
      if (isGridPath(control.path)) lingerGrid();
    },
    [commit, facts, lingerGrid],
  );

  const handleGroupReset = useCallback(
    (group: GroupDef) =>
      commit(groupResetChanges(saved, group, facts), `Reset ${group.title}`),
    [commit, saved, facts],
  );

  // On RAW, Temperature's history step reads in Kelvin, as its readout does.
  const temperatureDisplay = session.whiteBalance.temperatureDisplay;
  const handleWhiteBalanceCommit = (control: ControlDef, value: number) => {
    if (control.path === "whiteBalance.temperature" && temperatureDisplay) {
      commit(
        sliderChanges(control.path, value, facts),
        `Temperature ${temperatureDisplay.format(value)}`,
      );
    } else {
      handleSliderCommit(control, value);
    }
  };

  // ---- Auto ---------------------------------------------------------------

  const handleAutoTone = async () => {
    if (!engine) return;
    const isCurrent = beginTask();
    try {
      const tone = await engine.autoTone(saved);
      if (isCurrent()) commit(toneChanges(saved, tone), "Auto tone");
    } catch (err) {
      console.error("Photonamous: Auto tone failed", err);
      if (isCurrent()) reportProblem("Auto could not set the tone.");
    }
  };

  const handleAutoMonochromeMix = async () => {
    if (!engine) return;
    const isCurrent = beginTask();
    try {
      const mix = await engine.autoMonochromeMix(saved);
      if (!isCurrent()) return;
      if (mix) commit(bwMixChanges(saved, mix), "Auto black & white mix");
      else
        reportProblem(
          "Auto needs a GPU that renders in floating point; set the mix with the sliders.",
        );
    } catch (err) {
      console.error("Photonamous: Auto black & white mix failed", err);
      if (isCurrent())
        reportProblem("Auto could not set the black & white mix.");
    }
  };

  // ---- profile --------------------------------------------------------

  const handleProfile = (profile: DevelopProfile) => {
    if (profile.id !== saved.profile.id)
      commit({ "profile.id": profile.id }, `Profile: ${profile.name}`);
  };

  // Add profile…: the engine reads the file, it must be for this photo's camera and allowed on its file, the library keeps it, and it is chosen.
  const [isAddingProfile, setIsAddingProfile] = useState(false);
  const handleAddProfile = async (file: File) => {
    const cameraModel = photoInfo?.cameraModel;
    if (!engine || !cameraProfileStore || !cameraModel) return;
    setIsAddingProfile(true);
    const isCurrent = beginTask();
    try {
      const result = await importCameraProfile(
        file,
        {
          cameraModel,
          describe: (bytes) => engine.describeCameraProfile(bytes),
          fits: (a, b) => engine.cameraProfileFits(a, b),
          allowed: (embedPolicy) => engine.cameraProfileAllowed(embedPolicy),
        },
        cameraProfileStore,
      );
      if (!result.ok) {
        reportProblem(result.message);
        return;
      }
      // The library keeps it either way; it is chosen only for the photo it was added from.
      if (!isCurrent()) return;
      commit(
        { "profile.id": result.profile.id },
        `Profile: ${result.profile.description.name}`,
      );
      announce(`Added the profile ${result.profile.description.name}`);
    } finally {
      setIsAddingProfile(false);
    }
  };

  // ---- perspective ----------------------------------------------------

  /** A Perspective slider moved: its seen value written to the one stored path it is (perspective-controls.ts). */
  const handlePerspectiveChange = (control: ControlDef, value: number) => {
    setDraft(
      perspectiveSliderChanges(
        effectiveFraming(saved.framing),
        control.path,
        value,
      ),
    );
  };

  const handlePerspectiveCommit = (control: ControlDef, value: number) => {
    const changes = perspectiveSliderChanges(
      effectiveFraming(saved.framing),
      control.path,
      value,
    );
    commit(changes, perspectiveChangeLabel(control, value));
    if (Object.keys(changes).some(isGridPath)) lingerGrid();
  };

  const toggleGuides = () => {
    endGrid();
    session.tool.toggle({ kind: "guides" });
  };

  /**
   * Auto in the Perspective heading: the photo's lines found by the engine
   * on the picture as it is, and the correction for `mode` set on the
   * sliders as one step (perspective-auto.ts), or why nothing changed.
   * Said in the section and to screen readers.
   */
  const { isFindingLines, setIsFindingLines, autoNote, setAutoNote } =
    session.perspective;
  const handlePerspectiveAuto = async (mode: AutoMode) => {
    if (!engine || isFindingLines) return;
    endGrid();
    session.tool.dispatch({ type: "yield" });
    setIsFindingLines(true);
    const recipe = saved;
    const isCurrent = beginTask();
    const say = (text: string, after: Recipe = recipe) => {
      if (!isCurrent()) return;
      setAutoNote({ framing: JSON.stringify(after.framing), text });
      announce(text);
    };
    try {
      const frame = await settledFrame(engine, recipe);
      if (!isCurrent()) return;
      if (!frame) {
        say(
          "The picture is still catching up with the last change: try Auto again in a moment.",
        );
        return;
      }
      const detection = await engine.detectPerspective();
      if (!isCurrent()) return;
      if (!detection) {
        say("Auto could not read the photo’s lines.");
        return;
      }
      const outcome = solveAutoPerspective(detection, frame, recipe, mode);
      if (outcome.kind === "solved") {
        commit(outcome.changes, AUTO_LABEL);
        if (Object.keys(outcome.changes).some(isGridPath)) lingerGrid();
        say(outcome.message, applyChanges(recipe, outcome.changes));
      } else {
        say(outcome.message);
      }
    } catch (err) {
      console.error("Photonamous: perspective Auto failed", err);
      say("Auto could not read the photo’s lines.");
    } finally {
      setIsFindingLines(false);
    }
  };

  // ---- sections ---------------------------------------------------------

  const { sections, targeted, stars } = session;
  const tool = session.tool.current;
  const targetedButton = (section: TargetedSection, title: string) => (
    <TargetedAdjustButton
      section={title}
      hint={targetedButtonHint(section)}
      isOn={targeted.section === section}
      isDisabled={
        !canEdit || isBefore || isCropping || hidden.sections.has(section)
      }
      onToggle={() => targeted.toggle(section)}
    />
  );

  /** What a section's heading or body holds beyond its sliders: Auto, a picker, a switch. */
  const sectionExtras = (
    id: PanelSection["id"],
  ): Partial<ComponentProps<typeof ControlGroup>> => {
    const wb = session.whiteBalance;
    switch (id) {
      case "tone":
        return {
          onAuto: () => void handleAutoTone(),
          autoTitle: canEdit
            ? "Set the tone controls from the histogram"
            : "Auto is ready once the photo has loaded",
        };
      case "bwMix":
        return {
          onAuto: () => void handleAutoMonochromeMix(),
          autoTitle: canEdit
            ? "Set the mix from the photo’s colours"
            : "Auto is ready once the photo has loaded",
        };
      case "whiteBalance":
        return {
          ...(canEdit && wb.isPending
            ? { note: "Reading the camera’s white balance…" }
            : {}),
          ...(wb.displays ? { displays: wb.displays } : {}),
          onCommit: handleWhiteBalanceCommit,
          children: (
            <WhiteBalanceMenu
              recipe={shown}
              auto={wb.auto}
              presets={wb.presets}
              isDisabled={
                !canEdit ||
                isBefore ||
                wb.isPending ||
                hidden.sections.has("whiteBalance")
              }
              onCommit={commit}
              isPicking={tool.kind === "pickWhiteBalance"}
              onTogglePicker={() =>
                session.tool.toggle({ kind: "pickWhiteBalance" })
              }
            />
          ),
        };
      case "defringe":
        return {
          children: (
            <FringePickButton
              isPicking={tool.kind === "pickFringe"}
              isDisabled={
                !canEdit || isBefore || hidden.sections.has("defringe")
              }
              onToggle={() => session.tool.toggle({ kind: "pickFringe" })}
            />
          ),
        };
      case "lens":
        return {
          children: (
            <LensProfileSwitch
              state={lensDataState(
                shown.lens.profile,
                photoInfo?.lens,
                photoInfo?.lensOpens,
              )}
              corrects={photoInfo ? photoInfo.lens : undefined}
              cameraHad={
                shown.lens.profile === null ? photoInfo?.lensOpens : null
              }
              isDisabled={!canEdit || isBefore || hidden.sections.has("lens")}
              onChange={(isOn) => {
                const { changes, label } = lensProfileChanges(isOn);
                commit(changes, label);
              }}
            />
          ),
        };
      default:
        return {};
    }
  };

  /**
   * One tool of the Edit panel (`PANEL_SECTIONS`), in its group or, as
   * `copy`, in Starred: the same controls on the same edit, folded apart
   * (its own entry in the fold memory). Its heading ends in its star.
   */
  const renderSection = (
    section: PanelSection,
    copy: StarredTool | null = null,
    isFirst = false,
  ) => {
    const foldKey = copy ? starredKey(section.id) : section.id;
    // A tool never touched is folded, but the first its view shows, which starts open.
    const open = {
      isOpen: sections.isOpen(foldKey, isFirst),
      onToggle: () => sections.toggle(foldKey, isFirst),
    };
    const heading: ToolHeading = {
      star: {
        isStarred: copy?.isLeaving ? false : stars.isStarred(section.id),
        onToggle: () => stars.toggle(section.id, copy !== null),
      },
      unavailable: copy?.unavailable ?? null,
      isLeaving: copy?.isLeaving ?? false,
    };
    const isHidden = hidden.sections.has(section.id);
    switch (section.kind) {
      case "straighten":
        return (
          <ControlGroup
            key={foldKey}
            heading={heading}
            group={section.group}
            {...open}
            recipe={shown}
            facts={facts}
            isDisabled={!canEdit || isBefore || isCropping}
            onChange={handleSliderChange}
            onCommit={handleSliderCommit}
            onReset={handleGroupReset}
            onAuto={() => {
              endGrid();
              session.tool.toggle({ kind: "level" });
            }}
            autoLabel={tool.kind === "level" ? "Cancel" : "Level"}
            autoTitle="Draw along something in the photo that should be level; the Angle slider straightens by keyboard"
          />
        );
      case "perspective":
        return (
          <ControlGroup
            key={foldKey}
            heading={heading}
            group={PERSPECTIVE_GROUP}
            {...open}
            recipe={shown}
            facts={facts}
            values={perspectiveValues(shown)}
            controlNotes={perspectiveNotes(shown)}
            displays={PERSPECTIVE_DISPLAYS}
            isDisabled={!canEdit || isBefore || isCropping}
            onChange={handlePerspectiveChange}
            onCommit={handlePerspectiveCommit}
            onReset={handleGroupReset}
            onAuto={toggleGuides}
            headingActions={
              <PerspectiveAutoMenu
                isDisabled={!canEdit || isBefore || isCropping}
                isBusy={isFindingLines}
                onChoose={(mode) => void handlePerspectiveAuto(mode)}
              />
            }
            autoRef={session.refs.guidesButton}
            autoLabel={tool.kind === "guides" ? "Cancel" : "Guides"}
            autoTitle="Draw lines along things in the photo that should be upright or level, and Apply; the Vertical, Horizontal and Angle sliders do the same by keyboard"
          >
            {autoNote && autoNote.framing === JSON.stringify(saved.framing) && (
              <p
                className={styles.sectionNote}
                data-testid="perspective-auto-note"
              >
                {autoNote.text}
              </p>
            )}
          </ControlGroup>
        );
      case "sliders":
        return (
          <ControlGroup
            key={foldKey}
            heading={heading}
            group={section.group}
            {...open}
            hide={hidden.hideOf(section.id)}
            recipe={shown}
            facts={facts}
            isDisabled={
              !canEdit ||
              isBefore ||
              isHidden ||
              (section.id === "whiteBalance" && session.whiteBalance.isPending)
            }
            onChange={handleSliderChange}
            onCommit={handleSliderCommit}
            onReset={handleGroupReset}
            {...sectionExtras(section.id)}
          />
        );
      case "curves":
        return (
          <CurvesGroup
            key={foldKey}
            heading={heading}
            {...open}
            hide={hidden.hideOf(section.id)}
            recipe={shown}
            isDisabled={!canEdit || isBefore || isHidden}
            onDraft={setDraft}
            onCommit={commit}
            onCancel={cancelDraft}
            tool={targetedButton("curves", section.title)}
            channel={targeted.curveChannel}
            onChannelChange={targeted.setCurveChannel}
          />
        );
      case "colorCurves":
        return (
          <ColorCurvesGroup
            key={foldKey}
            heading={heading}
            {...open}
            hide={hidden.hideOf(section.id)}
            recipe={shown}
            isDisabled={!canEdit || isBefore || isHidden}
            onDraft={setDraft}
            onCommit={commit}
            onCancel={cancelDraft}
          />
        );
      case "tabs":
        return (
          <TabbedGroup
            key={foldKey}
            heading={heading}
            title={section.title}
            {...open}
            hide={hidden.hideOf(section.id)}
            tabs={section.tabs}
            {...(section.shared.length > 0
              ? { sharedControls: section.shared }
              : {})}
            recipe={shown}
            isDisabled={!canEdit || isBefore || isHidden}
            onChange={handleSliderChange}
            onCommit={handleSliderCommit}
            onReset={commit}
            {...(section.id === "colorByHue"
              ? {
                  tool: targetedButton("colorByHue", section.title),
                  tabId: targeted.hueField,
                  onTabChange: (id: string) =>
                    targeted.setHueField(id as HueField),
                }
              : { onFieldChange: setDraft, onFieldCommit: commit })}
          />
        );
      default: {
        const never: never = section;
        return never;
      }
    }
  };

  const profileMenu: ReactNode = photoInfo ? (
    <ProfileMenu
      profiles={photoInfo.profiles}
      profileId={shown.profile.id}
      isDisabled={!canEdit || isBefore}
      onSelect={handleProfile}
      note={photoInfo.colorNote}
      amount={
        photoInfo.isRaw
          ? {
              value: shown.profile.amount,
              onChange: (value) =>
                handleSliderChange(PROFILE_AMOUNT_CONTROL, value),
              onCommit: (value) =>
                handleSliderCommit(PROFILE_AMOUNT_CONTROL, value),
            }
          : null
      }
      added={photoInfo.addedProfiles}
      onAddProfile={
        photoInfo.takesAddedProfiles && cameraProfileStore
          ? (file) => void handleAddProfile(file)
          : null
      }
      isAdding={isAddingProfile}
      waiting={profileSignIn}
      onRemoveProfile={cameraProfileStore ? session.profiles.setRemoving : null}
    />
  ) : null;

  /** A group's Reset all: every tool of it back to its defaults, as one step. */
  const resetAllButton = (title: string, changes: RecipeValues) => (
    <div className={styles.panelFooter} data-card-name="Reset all">
      <button
        type="button"
        className={styles.toolButton}
        aria-label={`Reset all in ${title}`}
        title={`Put every tool of ${title} back to its defaults`}
        disabled={!canEdit || isBefore || Object.keys(changes).length === 0}
        onClick={() => commit(changes, `Reset ${title}`)}
      >
        Reset all
      </button>
    </div>
  );

  /** One group of the Edit panel, under its band, ending in its Reset all. */
  const renderGroup = (view: PanelGroupId) => {
    const group = panelGroupOf(view);
    const tools = toolsOf(view, photoKind);
    const resetAll = resetAllChanges(tools, saved, facts);
    const Icon = PANEL_VIEW_ICONS[view];
    return (
      <section
        className={styles.group}
        aria-labelledby={bandId}
        data-group={view}
      >
        <PanelBand
          id={bandId}
          icon={<Icon size={12} />}
          title={group.title}
          inUse={inUseCount(tools, saved, facts)}
        />
        {view === "color" && profileMenu}
        {tools.map((section, i) => renderSection(section, null, i === 0))}
        {resetAllButton(group.title, resetAll)}
      </section>
    );
  };

  /** Starred: a copy of each starred tool, in the panel's order; one line when there is none. */
  const renderStarred = () => {
    const copies = starredTools(stars.stars, stars.leaving, photoKind);
    const Icon = PANEL_VIEW_ICONS.starred;
    const inUse = copies.filter(
      (copy) =>
        copy.unavailable === null && isToolInUse(copy.section, saved, facts),
    ).length;
    return (
      <section
        className={styles.group}
        aria-labelledby={bandId}
        data-group="starred"
      >
        <PanelBand
          id={bandId}
          icon={<Icon size={12} />}
          title="Starred"
          inUse={inUse}
        />
        {copies.length === 0 ? (
          <p className={styles.starredEmpty}>
            Nothing starred yet. Press the star in a tool’s heading to keep a
            copy of the tool here.
          </p>
        ) : (
          copies.map((copy, i) => renderSection(copy.section, copy, i === 0))
        )}
      </section>
    );
  };

  /** A phone's cards of the view shown: Starred's copies, or a group's tools and its Reset all. */
  const renderCards = () => {
    if (view === "starred") {
      const copies = starredTools(stars.stars, stars.leaving, photoKind);
      if (copies.length === 0) {
        return (
          <p className={styles.starredEmpty} data-card-name="Starred">
            Nothing starred yet. Press the star in a tool’s heading to keep a
            copy of the tool here.
          </p>
        );
      }
      return copies.map((copy, i) => renderSection(copy.section, copy, i === 0));
    }
    const group = panelGroupOf(view);
    const tools = toolsOf(view, photoKind);
    return (
      <>
        {tools.map((section, i) => renderSection(section, null, i === 0))}
        {resetAllButton(group.title, resetAllChanges(tools, saved, facts))}
      </>
    );
  };

  if (openPanel === null) return null;
  const isMaskOrSpotDisabled = !canEdit || isBefore || isCropping;
  const isPhoneEdit = isMobile && openPanel === "edit";
  return (
    <>
      {isPhoneEdit && (
        <div className={styles.viewTabs}>
          <SegmentedTabs
            label="Edit groups"
            tabs={PANEL_VIEWS.map((id) => ({ id, label: panelViewTitle(id) }))}
            tabProps={tabProps}
          />
        </div>
      )}
      <div
        ref={panelRef}
        className={styles.panel}
        data-testid="edit-panel"
        data-panel={openPanel}
        {...(isPhoneEdit ? panelProps : {})}
      >
        {/* On a phone the histogram and the profile are the drawer's first card. */}
        {isMobile && (
          <div
            className={styles.lead}
            data-card-name={
              openPanel === "edit" && photoInfo
                ? "Histogram and profile"
                : "Histogram"
            }
          >
            <Histogram
              bins={session.histogram?.bins ?? null}
              hdrWhiteBin={session.histogram?.hdrWhiteBin ?? null}
            />
            {openPanel === "edit" && view === "color" && profileMenu}
          </div>
        )}
        {masks.isOpen && (
          <MaskPanel
            recipe={shown}
            selectedId={masks.selectedId}
            isDisabled={isMaskOrSpotDisabled}
            hiddenIds={hidden.masks}
            isHideDisabled={!isReady || isBefore}
            masks={{
              onAdd: masks.add,
              onDuplicate: masks.duplicate,
              onSelect: masks.select,
              onRename: (id, name) =>
                commit({ [`areas.${id}.name`]: name }, "Rename mask"),
              onInvert: (id, isInverted) => {
                commit(
                  { [`areas.${id}.invert`]: isInverted },
                  `${masks.labelOf(id)} ${isInverted ? "inverted" : "not inverted"}`,
                );
                // Inverting changes what the mask covers: the selected one shows for a moment, as after a change of shape.
                if (id === masks.selected?.id) masks.flash();
              },
              onDelete: (id) => {
                commit(removeArea(id), `Delete ${masks.labelOf(id)}`);
                if (masks.selectedId === id) masks.select(null);
              },
              onToggleHidden: (id) =>
                hidden.setMasks((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(id)) next.add(id);
                  return next;
                }),
            }}
            edits={{
              onChange: (control, value) => {
                masks.endFlash();
                handleSliderChange(control, value);
              },
              onCommit: handleSliderCommit,
              onDraftChanges: (changes) => {
                masks.endFlash();
                setDraft(changes);
              },
              onCancelDraft: cancelDraft,
              onCommitChanges: commit,
            }}
            components={{
              selectedId: masks.selectedComponentId,
              onSelect: masks.chooseComponent,
              onAdd: masks.addComponent,
              onChange: (changes, label) => {
                commit(changes, label);
                masks.flash();
              },
            }}
            shape={{
              place:
                masks.frame && masks.docSize
                  ? { frame: masks.frame, doc: masks.docSize }
                  : null,
              onChange: masks.draftShape,
              onCommit: masks.commitShape,
            }}
            brush={{
              settings: brush.settings,
              onChange: brush.onSettingsChange,
            }}
            range={{
              isPicking: masks.rangePicker.isPicking,
              onPick: masks.rangePicker.setPicking,
              onChange: (id, componentId, range) => {
                setDraft({
                  [`${componentPath(id, componentId)}range`]: { ...range },
                });
                masks.flash();
              },
              onCommit: (id, componentId, range, label) => {
                commit(
                  { [`${componentPath(id, componentId)}range`]: { ...range } },
                  label,
                );
                masks.flash();
              },
            }}
          />
        )}
        {spots.isOpen && (
          <SpotPanel
            recipe={shown}
            selectedId={spots.selectedId}
            isDisabled={isMaskOrSpotDisabled}
            placeFrame={
              spots.frame && spots.docSize
                ? { frame: spots.frame, doc: spots.docSize }
                : null
            }
            settings={spotTool.settings}
            onSettingsChange={spotTool.onSettingsChange}
            hide={{
              isHidden: hidden.isSpotsHidden,
              isDisabled: !isReady || isBefore,
              onToggle: () => hidden.setSpotsHidden((was) => !was),
            }}
            isTouch={session.isMobile}
            onSelect={spots.select}
            onDraft={(id, spot) => setDraft(spotValues(id, spot))}
            onCommit={(id, spot, label) => commit(spotValues(id, spot), label)}
            onDelete={spots.remove}
            onDeleteAll={spots.removeAll}
          />
        )}
        {openPanel === "edit" &&
          !isMobile &&
          (view === "starred" ? renderStarred() : renderGroup(view))}
        {openPanel === "edit" && isMobile && renderCards()}
      </div>
    </>
  );
}

/** A slider's history step: its history label (or its label) and the value it shows. */
function changeLabelOf(control: ControlDef, value: number): string {
  return changeLabel(
    control.historyLabel ?? control.label,
    control.path,
    value,
  );
}
