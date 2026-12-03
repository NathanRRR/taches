// Placement automatique des cartes sur le schéma.
//
// Choix (à la place d'ELK, envisagé dans le cahier des charges) : un algorithme maison, simple et
// déterministe, suffisant pour une centaine de cartes. Mêmes données → même placement.
// - Premier niveau : une zone par catégorie ; dans chaque zone, les cartes sont rangées en
//   rangées (« shelf packing »), les plus urgentes d'abord, et les cartes reliées entre elles
//   restent côte à côte (composantes connexes parcourues en largeur).
// - Sous-tâches : dessinées à l'intérieur de la carte parente, réduites d'un facteur commun pour
//   y tenir (zoom sémantique : elles deviennent lisibles en zoomant).
// Les cartes épinglées gardent la position enregistrée et sont exclues du rangement.

export const LAYOUT = {
  GAP: 36,
  ZONE_PAD: 40,
  ZONE_HEADER: 52,
  ZONE_GAP: 140,
  MAX_ROW_W: 2800,
} as const;

export const CHILD = {
  /** Bandeau de la carte parente gardé pour son titre quand ses sous-tâches sont affichées. */
  HEADER: 62,
  PAD: 14,
  GAP: 28,
  /** Une sous-tâche est toujours nettement plus petite que son parent. */
  MAX_SCALE: 0.55,
} as const;

export interface Size {
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface LayoutItem extends Size {
  id: string;
  categoryId: string | null;
  urgency: number;
  /** Départage stable (date de création en ms) quand deux cartes ont la même urgence. */
  order: number;
  pinned: boolean;
  posX: number | null;
  posY: number | null;
}

export interface Zone {
  categoryId: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardLayout {
  positions: Map<string, Point>;
  zones: Zone[];
}

/** Rangées de gauche à droite, retour à la ligne au-delà de `targetW`. */
export function shelfPack(sizes: Size[], targetW: number, gap: number): { positions: Point[]; width: number; height: number } {
  const positions: Point[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  let width = 0;
  for (const s of sizes) {
    if (x > 0 && x + s.w > targetW) {
      x = 0;
      y += rowH + gap;
      rowH = 0;
    }
    positions.push({ x, y });
    width = Math.max(width, x + s.w);
    rowH = Math.max(rowH, s.h);
    x += s.w + gap;
  }
  return { positions, width, height: sizes.length ? y + rowH : 0 };
}

// Urgence arrondie au dixième pour l'ordre : sans ça, l'urgence qui évolue de minute en minute
// ferait sans cesse permuter deux cartes voisines.
const bucket = (u: number) => Math.round(u * 10);

function byPriority(a: LayoutItem, b: LayoutItem): number {
  return bucket(b.urgency) - bucket(a.urgency) || a.order - b.order;
}

/** Ordre de rangement d'un groupe : composantes reliées gardées contiguës, les plus urgentes d'abord. */
export function orderGroup(items: LayoutItem[], links: Array<[string, string]>): LayoutItem[] {
  const ids = new Set(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const adjacency = new Map<string, Set<string>>();
  for (const [a, b] of links) {
    if (a === b || !ids.has(a) || !ids.has(b)) continue;
    if (!adjacency.has(a)) adjacency.set(a, new Set());
    if (!adjacency.has(b)) adjacency.set(b, new Set());
    adjacency.get(a)!.add(b);
    adjacency.get(b)!.add(a);
  }

  const sorted = [...items].sort(byPriority);
  const seen = new Set<string>();
  const components: LayoutItem[][] = [];
  for (const start of sorted) {
    if (seen.has(start.id)) continue;
    // Parcours en largeur depuis la carte la plus urgente du groupe encore libre.
    const component: LayoutItem[] = [];
    const queue = [start];
    seen.add(start.id);
    while (queue.length) {
      const current = queue.shift()!;
      component.push(current);
      const neighbours = [...(adjacency.get(current.id) ?? [])]
        .filter((id) => !seen.has(id))
        .map((id) => byId.get(id)!)
        .sort(byPriority);
      for (const n of neighbours) {
        seen.add(n.id);
        queue.push(n);
      }
    }
    components.push(component);
  }
  // `sorted` étant parcouru par urgence décroissante, les composantes sont déjà dans le bon ordre.
  return components.flat();
}

export function layoutBoard(
  items: LayoutItem[],
  links: Array<[string, string]>,
  categoryOrder: string[],
): BoardLayout {
  const positions = new Map<string, Point>();
  const free: LayoutItem[] = [];
  for (const item of items) {
    if (item.pinned && item.posX !== null && item.posY !== null) {
      positions.set(item.id, { x: item.posX, y: item.posY });
    } else {
      free.push(item);
    }
  }

  const known = new Set(categoryOrder);
  const groups = new Map<string | null, LayoutItem[]>();
  for (const item of free) {
    const key = item.categoryId && known.has(item.categoryId) ? item.categoryId : null;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }

  const zones: Zone[] = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowH = 0;
  for (const key of [...categoryOrder, null]) {
    const group = groups.get(key);
    if (!group?.length) continue;

    const ordered = orderGroup(group, links);
    const area = ordered.reduce((sum, i) => sum + (i.w + LAYOUT.GAP) * (i.h + LAYOUT.GAP), 0);
    const maxW = Math.max(...ordered.map((i) => i.w));
    // Zone un peu plus large que haute (écrans en paysage).
    const targetW = Math.max(maxW, Math.sqrt(area) * 1.5);
    const pack = shelfPack(ordered, targetW, LAYOUT.GAP);

    const zoneW = pack.width + 2 * LAYOUT.ZONE_PAD;
    const zoneH = pack.height + LAYOUT.ZONE_HEADER + LAYOUT.ZONE_PAD;
    if (cursorX > 0 && cursorX + zoneW > LAYOUT.MAX_ROW_W) {
      cursorX = 0;
      cursorY += rowH + LAYOUT.ZONE_GAP;
      rowH = 0;
    }
    const zone = { categoryId: key, x: cursorX, y: cursorY, w: zoneW, h: zoneH };
    zones.push(zone);
    ordered.forEach((item, i) => {
      positions.set(item.id, {
        x: zone.x + LAYOUT.ZONE_PAD + pack.positions[i].x,
        y: zone.y + LAYOUT.ZONE_HEADER + pack.positions[i].y,
      });
    });
    cursorX += zoneW + LAYOUT.ZONE_GAP;
    rowH = Math.max(rowH, zoneH);
  }

  return { positions, zones };
}

/**
 * Sous-tâches dans la carte parente (coordonnées dans le repère de la carte, à sa taille
 * naturelle). Essaie toutes les répartitions en colonnes et garde celle qui permet la plus grande
 * échelle commune.
 */
export function layoutChildren(parent: Size, children: Size[]): { scale: number; positions: Point[] } {
  if (children.length === 0) return { scale: 0, positions: [] };
  const body = {
    x: CHILD.PAD,
    y: CHILD.HEADER,
    w: parent.w - 2 * CHILD.PAD,
    h: parent.h - CHILD.HEADER - CHILD.PAD,
  };
  const maxW = Math.max(...children.map((c) => c.w));

  let best = { scale: 0, pack: shelfPack(children, maxW, CHILD.GAP) };
  for (let cols = 1; cols <= children.length; cols++) {
    const pack = shelfPack(children, cols * (maxW + CHILD.GAP), CHILD.GAP);
    const scale = Math.min(body.w / pack.width, body.h / pack.height, CHILD.MAX_SCALE);
    if (scale > best.scale) best = { scale, pack };
  }

  const offsetX = (body.w - best.pack.width * best.scale) / 2;
  return {
    scale: best.scale,
    positions: best.pack.positions.map((p) => ({
      x: body.x + offsetX + p.x * best.scale,
      y: body.y + p.y * best.scale,
    })),
  };
}
