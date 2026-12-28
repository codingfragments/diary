// Graphical Page Annotator: pure coordinate math shared by frontend canvas and LLM prompts.
// Maps browser canvas pixel coordinates 1:1 into the exact Typst page space.
// Orientation-scoped (SETUP.md section 7): portrait sessions use 460.8 x 614.4 pt,
// landscape sessions use 614.4 x 460.8 pt; coordinates always live in the session's
// own page space, origin top-left.

export const PAGE_W_PT = 460.8;
export const PAGE_H_PT = 614.4;
export const LANDSCAPE_PAGE_W_PT = 614.4;
export const LANDSCAPE_PAGE_H_PT = 460.8;

export type AnnotationOrientation = "portrait" | "landscape";

// Resolve the effective page dimensions for an orientation (custom profiles may
// override sizes; the session must always carry its resolved values).
export function orientationPageDims(orientation: AnnotationOrientation): { w: number; h: number } {
  return orientation === "landscape"
    ? { w: LANDSCAPE_PAGE_W_PT, h: LANDSCAPE_PAGE_H_PT }
    : { w: PAGE_W_PT, h: PAGE_H_PT };
}

export type AnnotationTool = "box" | "arrow" | "freehand" | "pin";

export interface Pt {
  x: number;
  y: number;
}

export interface BoxAnnotation {
  id: string;
  tool: "box";
  rect_pt: { x: number; y: number; w: number; h: number };
  color: string;
  comment: string;
}

export interface ArrowAnnotation {
  id: string;
  tool: "arrow";
  from_pt: Pt;
  to_pt: Pt;
  color: string;
  comment: string;
}

export interface FreehandAnnotation {
  id: string;
  tool: "freehand";
  points_pt: Pt[];
  color: string;
  comment: string;
}

export interface PinAnnotation {
  id: string;
  tool: "pin";
  at_pt: Pt;
  color: string;
  comment: string;
}

export type Annotation = BoxAnnotation | ArrowAnnotation | FreehandAnnotation | PinAnnotation;

export interface AnnotationSession {
  version: 1;
  pageType: string;
  profile: string;
  orientation?: AnnotationOrientation; // omitted legacy sessions normalize to portrait
  pageW_pt: number;
  pageH_pt: number;
  annotations: Annotation[];
}

// Convert display CSS-pixel coordinates to exact pt page coordinates.
// Page dimensions default to portrait for legacy callers; orientation-scoped
// callers pass the session's resolved dimensions.
export function cssToPt(cssX: number, cssY: number, displayW: number, displayH: number, pageW = PAGE_W_PT, pageH = PAGE_H_PT): Pt {
  return {
    x: (cssX / displayW) * pageW,
    y: (cssY / displayH) * pageH,
  };
}

export function ptToCss(p: Pt, displayW: number, displayH: number, pageW = PAGE_W_PT, pageH = PAGE_H_PT): Pt {
  return {
    x: (p.x / pageW) * displayW,
    y: (p.y / pageH) * displayH,
  };
}

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function validateAnnotationSession(raw: unknown): { ok: true; session: AnnotationSession } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Annotation session must be an object"] };
  }
  const s = raw as Record<string, any>;
  if (s.version !== 1) errors.push("version must be 1");
  if (typeof s.pageType !== "string" || !s.pageType) errors.push("pageType must be a non-empty string");
  if (typeof s.profile !== "string" || !s.profile) errors.push("profile must be a non-empty string");
  // Orientation-scoped geometry (SETUP.md section 7): omitted orientation
  // normalizes to portrait (legacy sessions); stated orientation must match
  // the standard dimensions for that orientation.
  const orientation: AnnotationOrientation = s.orientation === "landscape" ? "landscape" : "portrait";
  if (s.orientation !== undefined && s.orientation !== "portrait" && s.orientation !== "landscape") {
    errors.push("orientation must be 'portrait' or 'landscape'");
  }
  const dims = orientationPageDims(orientation);
  if (s.pageW_pt !== dims.w || s.pageH_pt !== dims.h) {
    errors.push(`pageW_pt/pageH_pt must be exactly ${dims.w}x${dims.h} for ${orientation}`);
  }
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;

  if (!Array.isArray(s.annotations)) {
    errors.push("annotations must be an array");
  } else if (s.annotations.length > 50) {
    errors.push("too many annotations (max 50)");
  } else {
    const seen = new Set<string>();
    for (const [i, a] of s.annotations.entries()) {
      if (!a || typeof a !== "object") {
        errors.push(`annotations[${i}] must be an object`);
        continue;
      }
      if (typeof a.id !== "string" || !ID_RE.test(a.id)) {
        errors.push(`annotations[${i}].id must match [a-z0-9-]`);
      } else if (seen.has(a.id)) {
        errors.push(`Duplicate annotation id '${a.id}'`);
      } else {
        seen.add(a.id);
      }
      if (!HEX_RE.test(String(a.color))) errors.push(`annotations[${i}].color must be a 6-digit hex color`);
      if (typeof a.comment !== "string" || a.comment.length > 300) {
        errors.push(`annotations[${i}].comment must be a string (max 300 chars)`);
      }

      const chkPt = (p: any, label: string) => {
        if (!p || typeof p.x !== "number" || typeof p.y !== "number" || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
          errors.push(`${label} must have finite numeric x/y`);
          return false;
        }
        if (p.x < 0 || p.x > dims.w || p.y < 0 || p.y > dims.h) {
          errors.push(`${label} outside page bounds 0..${dims.w} x 0..${dims.h}`);
          return false;
        }
        return true;
      };

      if (a.tool === "box") {
        const r = a.rect_pt;
        if (
          !r || typeof r.x !== "number" || typeof r.y !== "number" || typeof r.w !== "number" || typeof r.h !== "number" ||
          !Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.w) || !Number.isFinite(r.h) ||
          r.w <= 0 || r.h <= 0
        ) {
          errors.push(`annotations[${i}].rect_pt must have positive finite w/h`);
        } else if (r.x < 0 || r.y < 0 || r.x + r.w > dims.w + 0.01 || r.y + r.h > dims.h + 0.01) {
          errors.push(`annotations[${i}].rect_pt extends outside the page`);
        }
      } else if (a.tool === "arrow") {
        if (!chkPt(a.from_pt, `annotations[${i}].from_pt`)) { /* logged */ }
        if (!chkPt(a.to_pt, `annotations[${i}].to_pt`)) { /* logged */ }
      } else if (a.tool === "freehand") {
        if (!Array.isArray(a.points_pt) || a.points_pt.length < 2) {
          errors.push(`annotations[${i}].points_pt must be an array of >= 2 points`);
        } else if (a.points_pt.length > 500) {
          errors.push(`annotations[${i}].points_pt too long (max 500 points)`);
        } else {
          for (const [j, p] of a.points_pt.entries()) {
            chkPt(p, `annotations[${i}].points_pt[${j}]`);
          }
        }
      } else if (a.tool === "pin") {
        chkPt(a.at_pt, `annotations[${i}].at_pt`);
      } else {
        errors.push(`annotations[${i}].tool must be box, arrow, freehand, or pin`);
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  const normalized = { ...s, orientation } as unknown as AnnotationSession;
  return { ok: true, session: normalized };
}

// Render the annotation session as a concise, unambiguous text block for non-vision LLM prompts.
export function annotationsToPromptText(session: AnnotationSession): string {
  const fmt = (p: Pt) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
  const orientation: AnnotationOrientation = session.orientation === "landscape" ? "landscape" : "portrait";
  const dims = orientationPageDims(orientation);
  const lines: string[] = [
    `Annotated page: ${session.pageType} (profile: ${session.profile}, orientation: ${orientation}).`,
    `Coordinate space: ${dims.w} x ${dims.h} pt (${orientation} page size; origin top-left; coordinates are in THIS orientation's page space only).`,
    `Annotations (${session.annotations.length}):`,
  ];
  for (const a of session.annotations) {
    if (a.tool === "box") {
      lines.push(
        `#${a.id} [BOX] rect: x=${a.rect_pt.x.toFixed(1)} y=${a.rect_pt.y.toFixed(1)} w=${a.rect_pt.w.toFixed(1)} h=${a.rect_pt.h.toFixed(1)} — comment: ${a.comment || "(none)"}`,
      );
    } else if (a.tool === "arrow") {
      lines.push(`#${a.id} [ARROW] from ${fmt(a.from_pt)} to ${fmt(a.to_pt)} — comment: ${a.comment || "(none)"}`);
    } else if (a.tool === "freehand") {
      const pts = a.points_pt.map(fmt).join(" -> ");
      lines.push(`#${a.id} [FREEHAND] ${pts} — comment: ${a.comment || "(none)"}`);
    } else if (a.tool === "pin") {
      lines.push(`#${a.id} [PIN] at ${fmt(a.at_pt)} — comment: ${a.comment || "(none)"}`);
    }
  }
  return lines.join("\n");
}
