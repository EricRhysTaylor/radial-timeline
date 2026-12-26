/**
 * Radial Timeline Plugin for Obsidian — Layout Constants
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 * 
 * Central configuration for all timeline geometry and layout dimensions.
 * Adjust these values to tune the visual appearance and spacing of timeline elements.
 */

// =============================================================================
// SVG CANVAS
// =============================================================================

/** Total SVG canvas size (1600px = 800px radius) */
export const SVG_SIZE = 1600;

/*
 * Text on a curve is centered on its path with `dy` on the <text> element, in em.
 * `dominant-baseline` does the same in Chromium, but WebKit (iPad) ignores it on
 * text that follows a path, and the label rides high: an Act label at the top
 * edge is cut off. Every engine applies `dy`. The values are the interface
 * font's, measured in Obsidian on the Mac: 'middle' is half its x-height,
 * 'central' is half of ascent minus descent.
 */
export const PATH_TEXT_MIDDLE_DY_EM = 0.265;
export const PATH_TEXT_CENTRAL_DY_EM = 0.39;

/*
 * Chronologue start and end date labels at 12 o'clock: the year over the date.
 * Their font is 17px (`.rt-date-boundary` in timeline.css). The two lines sit
 * close enough to read as one label, with room for the 3px outline between them
 * (Eric, 2026-12-12: "no big vertical gap between the text").
 */
export const CHRONOLOGUE_BOUNDARY_LINE_SPACING_EM = 1.1;

/**
 * The year line is centred on its path, so a larger font grows it upward. The
 * line moves down by half the growth from the old 14px, (17 - 14) / 2 = 1.5px
 * of the 17px font, so its top stays where it was: at the top edge of the
 * drawing, where higher would clip.
 */
export const CHRONOLOGUE_BOUNDARY_FIRST_LINE_SHIFT_EM = 1.5 / 17;

/** Start and end dates are one or two lines; both are always drawn, so a calendar swap has a second line to fill. */
export const CHRONOLOGUE_BOUNDARY_LINES = 2;

/**
 * The `dy` of a boundary label's line: the first keeps its top in place, the
 * next follow close below. Each line is its own <text> on the same path: WebKit
 * misplaces a <tspan x dy> inside a textPath, and both engines agree on this.
 */
export function chronologueBoundaryLineDy(lineIndex: number): string {
    const em = PATH_TEXT_MIDDLE_DY_EM + CHRONOLOGUE_BOUNDARY_FIRST_LINE_SHIFT_EM + lineIndex * CHRONOLOGUE_BOUNDARY_LINE_SPACING_EM;
    return `${em.toFixed(3)}em`;
}

// =============================================================================
// TIMELINE STATUS ICONS - ICON-CENTERED POSITIONING
// =============================================================================
// 
// All positions define the CENTER of the 24x24 icon.
// This is the canonical reference point for alignment.
//
// Layout pattern for each indicator:
//   Group at (ICON_X, ICON_Y) ← icon center position
//   ├── Icon: translate(-12, -12) ← centers 24px icon at origin
//   └── Text: y = TEXT_ABOVE_ICON_OFFSET ← positioned above icon
//
// To add a new icon: define its center position, use the same pattern.
// =============================================================================

/** Standard icon size (px) */
export const STATUS_ICON_SIZE = 24;

/** Offset to center a 24px icon at origin: -12 */
export const STATUS_ICON_CENTER_OFFSET = -(STATUS_ICON_SIZE / 2);

/** Text baseline offset above icon center (negative = above) */
export const STATUS_TEXT_ABOVE_ICON = -22;

// -----------------------------------------------------------------------------
// BOTTOM-LEFT: Version/Bug Indicator
// -----------------------------------------------------------------------------

/** X position for Version/Bug icon CENTER */
export const VERSION_ICON_X = -750;

/** Y position for Version/Bug icon CENTER */
export const VERSION_ICON_Y = 756;

// -----------------------------------------------------------------------------
// BOTTOM-LEFT: APR Refresh Indicator (above Version)
// -----------------------------------------------------------------------------

/** Vertical gap between APR and Version icon centers */
export const APR_ABOVE_VERSION_GAP = 70;

/** X position for APR icon CENTER (same as Version for alignment) */
export const APR_ICON_X = VERSION_ICON_X;

/** Y position for APR icon CENTER */
export const APR_ICON_Y = VERSION_ICON_Y - APR_ABOVE_VERSION_GAP;

// =============================================================================
// RADII - CORE STRUCTURE
// =============================================================================

/** Where subplot rings start from center */
export const INNER_RADIUS = 200;

/** Half the side of the square that holds the zero state's centre text, inside the progress ring. */
export const ZERO_STATE_CENTER_HALF = 160;

/** Where subplot rings end in Main Plot mode (more room since beats hidden) */
export const SUBPLOT_OUTER_RADIUS_MAINPLOT = 778;

/* Where subplot rings end in Narrative and Gossamer. */
export const SUBPLOT_OUTER_RADIUS_STANDARD = 766;

// DRAG SCENE FEATURE //
// Narrative runs the drag arc just beyond the scene rings.
// Chronologue's month and date labels sit at 790+, so its drag arc takes the
// Shift elapsed-time lane instead (ELAPSED_ARC_RADIUS).

/** Absolute radius for the drag arc line in Narrative mode (px) */
export const DRAG_DROP_ARC_RADIUS = 786;

/** The drop tick hangs inward from the drag arc; its outer tip sits this far inside it (px) */
export const DRAG_DROP_TICK_INSET = 1;

/** Length of the drag drop tick marker (px) */
export const DRAG_DROP_TICK_LENGTH = 10;

/** Where subplot rings end in Chronologue mode (smaller for time details) */
export const SUBPLOT_OUTER_RADIUS_CHRONOLOGUE = 750;

// =============================================================================
// RADII - CHARACTER LANES (Narrative)
// =============================================================================

/** Thickness of one character lane; a POV mark fills it, any other appearance half. */
export const CHARACTER_LANE_HEIGHT = 7;

/** Space between neighbouring character lanes. */
export const CHARACTER_LANE_GAP = 2;

/** Space kept clear above the outermost lane and below the innermost. */
export const CHARACTER_LANE_PADDING = 3;

// =============================================================================
// RADII - BACKDROP RING
// =============================================================================

/** Height (thickness) of the Backdrop Ring */
export const BACKDROP_RING_HEIGHT = 20;

/** Vertical offset for the backdrop segment labels relative to ring center */
export const BACKDROP_TITLE_RADIUS_OFFSET = -2;

// =============================================================================
// RADII - OUTER LABELS AND TICKS
// =============================================================================

/** Where month labels are positioned on outer edge */
export const MONTH_LABEL_RADIUS = 790;

/** Where chronologue boundary start/end dates are positioned */
export const CHRONOLOGUE_DATE_RADIUS = 792;

/** Outer edge of month tick marks */
export const MONTH_TICK_END = 799;

/** Inner edge of month tick marks */
export const MONTH_TICK_START = 764;

/** Where act labels are positioned (px from center) */
export const ACT_LABEL_RADIUS = 790;

export const CHAPTER_MARKER_COMBINED_BADGE_WIDTH = 34;
/** One circle for all upright badges. Reserve half the widest badge and one unit for its edge. */
export const NARRATIVE_CHAPTER_MARKER_RADIUS = SVG_SIZE / 2 - CHAPTER_MARKER_COMBINED_BADGE_WIDTH / 2 - 1;

// =============================================================================
// RADII - CHRONOLOGUE ARCS
// =============================================================================

/** Absolute radius for chronologue duration arcs (750 + 8px offset) */
export const CHRONOLOGUE_DURATION_ARC_RADIUS = 758;

/**
 * Absolute radius for the Narrative runtime view's scene arcs. The runtime view
 * pulls the rings in to the Chronologue radius (750), so its arcs take the same
 * lane as Chronologue's duration arcs.
 */
export const NARRATIVE_RUNTIME_ARC_RADIUS = 758;

/** Absolute radius for the two-scene comparison arc (Shift, and the Narrative runtime view) */
export const ELAPSED_ARC_RADIUS = 766;

/** Length of elapsed time arc endpoint markers (px) */
export const ELAPSED_TICK_LENGTH = 14;

// =============================================================================
// RADII - CHRONOLOGUE MICRO RINGS
// =============================================================================

/** Width of backdrop micro rings (px) */
export const MICRO_RING_WIDTH = 6;

/** Gap between micro ring lanes (px) */
export const MICRO_RING_GAP = 2;


/** Default progress ring radius offset (px, relative to lineInnerRadius) */
export const PROGRESS_RING_RADIUS_OFFSET = 13;

/** Progress ring base stroke width (px) */
export const PROGRESS_RING_BASE_WIDTH = 11;

/** Width of the active writing-session timer ring (px) */
export const SESSION_TIMER_RING_WIDTH = 5;

/** Progress-ring width used to keep the writing-session timer ring anchored while the visual progress ring can grow. */
export const SESSION_TIMER_RING_PROGRESS_WIDTH_ANCHOR = 8;

/** Progress-ring radius offset used to keep the writing-session timer ring anchored while the visual progress ring can move. */
export const SESSION_TIMER_RING_PROGRESS_RADIUS_OFFSET_ANCHOR = 10;

/** Gap between the progress ring outer edge and the writing-session timer ring (px) */
export const SESSION_TIMER_RING_GAP = 2;

// =============================================================================
// INSETS AND OFFSETS
// =============================================================================

/** Fixed pixels inward from scene's outer boundary for title path */
export const SCENE_TITLE_INSET = 22;

/** Share the title's growth across the baseline so it stays clear of the number. */
export function sceneTitleInset(fontSize: number): number {
    return SCENE_TITLE_INSET + Math.max(0, fontSize - 19) * 0.5;
}

export const NARRATIVE_BEAT_LABEL_FONT_SIZE_PX = 16;
/** Radius of the beat label path before reserving space for chapters */
export const BEAT_TEXT_RADIUS = 769;
/** Leave a separate lane for the chapter badges beyond the beat names. */
export const CHAPTER_BADGE_REACH = Math.hypot(CHAPTER_MARKER_COMBINED_BADGE_WIDTH / 2, 9);
// Allow the 3-unit baseline shift, the largest beat lettering and a 2-unit gap.
export const CHAPTER_LANE_INSET = Math.ceil(
    BEAT_TEXT_RADIUS + 3 + NARRATIVE_BEAT_LABEL_FONT_SIZE_PX * 1.15 + 2
    - (NARRATIVE_CHAPTER_MARKER_RADIUS - CHAPTER_BADGE_REACH)
);

/** Small start nudge for text paths (radians) */
/**
 * Where a scene title starts along its arc, measured from the scene's start
 * edge: the text path begins TEXTPATH_START_NUDGE_PX after the edge (so the
 * path never starts exactly on the clip boundary) and the text sits
 * TEXTPATH_START_OFFSET_PX further along it. Both are pixels, so the gap is
 * the same on every ring; an angular nudge grew with radius and wasted
 * 15-20px on the outer rings.
 */
export const TEXTPATH_START_NUDGE_PX = 1;
export const TEXTPATH_START_OFFSET_PX = 4;

// =============================================================================
// SIZING
// =============================================================================

/** Width of plot beat slices at a given radius (px, converted to radians via PLOT_PIXEL_WIDTH / middleRadius) */
export const PLOT_PIXEL_WIDTH = 18;

// =============================================================================
// TEXT RENDERING - BEAT LABELS
// =============================================================================
/** Extra pixels added to estimated beat label width */
export const PADDING_RENDER_PX = 24;

/** Extra breathing room between beat labels when they stack (px) */
export const BEAT_LABEL_BREATHING_ROOM_PX = 10;

/**
 * Longest In This Book name shown on the ring while a beat is hovered. Fifteen
 * Save the Cat names at this length still fit once around the ring; the full
 * line stays in the hover card.
 */
export const BEAT_IN_BOOK_LABEL_MAX_CHARS = 28;

// =============================================================================
// READABILITY SCALING
// =============================================================================
// --- Number Squares ---

/** Compact width measurement for number badges. Keep the existing footprint on crowded rings. */
export const NUMBER_SQUARE_FONT_SIZE_PX = 13;

/** Base height of number squares (px) */
export const NUMBER_SQUARE_HEIGHT_PX = 18;

/** Total horizontal padding inside number squares (px) - split evenly left/right */
export const NUMBER_SQUARE_PADDING_PX = 7;

/** Letter spacing for number square text (em) */
export const NUMBER_SQUARE_LETTER_SPACING_EM = 0.03;

// --- Beat Labels ---

/** Base font sizes for beat labels, shared by SVG styling and arc measurement. */
export const BEAT_LABEL_FONT_SIZE_PX = 13;

/** Letter spacing for beat labels (em) */
export const BEAT_LABEL_LETTER_SPACING_EM = 0.07;

/** Initial horizontal position for mode title text (overwritten dynamically to track the leftmost button) */
export const MODE_TITLE_POS_X = 598;

/** Vertical position for mode title text */
export const MODE_TITLE_POS_Y = -755;

/** Horizontal center position for mode selector buttons */
export const MODE_SELECTOR_POS_X = 658;

/** Vertical position for mode selector buttons */
export const MODE_SELECTOR_POS_Y = -740;

/** Horizontal position for chronologue shift button */
export const SHIFT_BUTTON_POS_X = -700;

/** Vertical position for chronologue shift button */
export const SHIFT_BUTTON_POS_Y = -740;

// =============================================================================
// GRID MODE
// =============================================================================

export const GRID_CELL_BASE = 22;
export const GRID_CELL_WIDTH_EXTRA = 9; // width = round(base*1.5) + extra
export const GRID_CELL_GAP_X = 2;
export const GRID_CELL_GAP_Y = 4;
export const GRID_HEADER_OFFSET_Y = 12;
