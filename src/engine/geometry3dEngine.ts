import {
  Geometry3DCustomMark,
  Geometry3DCustomPoint,
  Geometry3DCustomSegment,
  Geometry3DSlicePlane,
  Geometry3DSolidType,
  Geometry3DState,
} from './figureTypes';

/**
 * 3D Spatial Geometry Engine for 32 genuinely distinct THPT/THCS models (MathFix EDU Studio):
 * - 32 unique 3D geometries (pyramids, prisms, frustums, cylinders, cones, spheres, planes, Oxyz, octahedron)
 * - Dynamic camera-dependent hidden-edge classification (solid visible vs dashed hidden)
 * - Real geometric plane-polyhedron cross-section computation (exact edge clipping & cyclic polygon ordering)
 * - Interactive construction primitives: midpoint, centroid, altitude foot, ratio division point, connecting segments,
 *   right-angle / angle / parallel marks
 * - High-precision standalone SVG export & TikZ (`tikz-3dplot` / `tikzpicture`) LaTeX code export
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SolidEdgeDef {
  a: string;
  b: string;
  forceDashed?: boolean;
  accent?: boolean;
  arrow?: boolean;
}

export interface SolidFaceDef {
  vertices: string[];
  accent?: boolean;
  doubleSided?: boolean;
}

export interface SolidMeshDef {
  title: string;
  vertices: Record<string, Vec3>;
  labelKeys: string[];
  edges: SolidEdgeDef[];
  faces: SolidFaceDef[];
  curved?: 'cylinder' | 'cone' | 'cone_frustum' | 'sphere' | 'sphere_cut' | 'cone_axial';
}

export const GEOMETRY_3D_LABELS: Record<Geometry3DSolidType, string> = {
  // 14 Core Models
  cube: 'Hình lập phương ABCD.A\'B\'C\'D\'',
  cuboid: 'Hình hộp chữ nhật ABCD.A\'B\'C\'D\'',
  parallelepiped: 'Hình hộp xiên ABCD.A\'B\'C\'D\'',
  triangular_prism: 'Lăng trụ tam giác ABC.A\'B\'C\'',
  square_pyramid: 'Hình chóp tứ giác đều S.ABCD',
  tetrahedron: 'Tứ diện S.ABC',
  cylinder: 'Hình trụ tròn xoay',
  cone: 'Hình nón tròn xoay',
  sphere: 'Mặt cầu tâm O bán kính R',
  plane: 'Mặt phẳng (P) và vectơ pháp tuyến',
  space_line: 'Đường thẳng cắt mặt phẳng (P)',
  intersection_line: 'Giao tuyến hai mặt phẳng',
  cross_section: 'Thiết diện hình chóp S.ABCD',
  oxyz_axes: 'Hệ trục tọa độ Oxyz và điểm M',
  // 18 Additional Studio Models (Total = 32 distinct 3D models)
  regular_triangular_pyramid: 'Hình chóp tam giác đều S.ABC',
  right_triangular_pyramid: 'Hình chóp tam giác có SA ⊥ (ABC)',
  right_square_pyramid: 'Hình chóp tứ giác có SA ⊥ (ABCD)',
  rectangular_pyramid: 'Hình chóp đáy hình chữ nhật S.ABCD',
  trapezoid_pyramid: 'Hình chóp đáy hình thang S.ABCD',
  pentagonal_pyramid: 'Hình chóp ngũ giác đều S.ABCDE',
  hexagonal_pyramid: 'Hình chóp lục giác đều S.ABCDEF',
  regular_tetrahedron: 'Tứ diện đều ABCD',
  right_triangular_prism: 'Lăng trụ đứng tam giác vuông',
  oblique_triangular_prism: 'Lăng trụ xiên tam giác ABC.A\'B\'C\'',
  regular_pentagonal_prism: 'Lăng trụ đứng ngũ giác đều',
  regular_hexagonal_prism: 'Lăng trụ đứng lục giác đều',
  pyramid_frustum_square: 'Hình chóp cụt tứ giác đều',
  pyramid_frustum_triangle: 'Hình chóp cụt tam giác đều',
  cone_frustum: 'Hình nón cụt tròn xoay',
  regular_octahedron: 'Hình bát diện đều (Octahedron)',
  sphere_cutting_plane: 'Mặt cầu cắt bởi mặt phẳng (P)',
  cone_axial_section: 'Hình nón và thiết diện qua trục',
};

export function createDefaultGeometry3DState(
  solidType: Geometry3DSolidType = 'square_pyramid'
): Geometry3DState {
  return {
    solidType,
    azimuthDeg: -34,
    elevationDeg: 22,
    zoom: 1,
    showHiddenEdges: true,
    showLabels: true,
    showAxes: solidType === 'oxyz_axes',
    showFacesFill: true,
    strokeColor: '#0f172a',
    accentColor: '#2563eb',
    customLabels: {},
    customPoints: [],
    customSegments: [],
    customMarks: [],
    slicePlane: { enabled: false, nx: 0, ny: 1, nz: 0.25, offset: 0.1 },
  };
}

function buildRegularPolygon(n: number, radius: number, y: number, angleOffset = 0): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const th = angleOffset + (i / n) * Math.PI * 2;
    pts.push({
      x: Number((radius * Math.cos(th)).toFixed(4)),
      y,
      z: Number((radius * Math.sin(th)).toFixed(4)),
    });
  }
  return pts;
}

function buildRegularPyramidMesh(title: string, n: number, r = 1.15): SolidMeshDef {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const basePts = buildRegularPolygon(n, r, -0.95, Math.PI / n);
  const vertices: Record<string, Vec3> = { S: { x: 0, y: 1.35, z: 0 }, O: { x: 0, y: -0.95, z: 0 } };
  const baseNames: string[] = [];
  for (let i = 0; i < n; i++) {
    const k = letters[i];
    vertices[k] = basePts[i];
    baseNames.push(k);
  }
  const faces: SolidFaceDef[] = [{ vertices: [...baseNames].reverse() }];
  const edges: SolidEdgeDef[] = [{ a: 'S', b: 'O', forceDashed: true, accent: true }];
  for (let i = 0; i < n; i++) {
    const a = baseNames[i];
    const b = baseNames[(i + 1) % n];
    faces.push({ vertices: ['S', a, b] });
    edges.push({ a, b });
    edges.push({ a: 'S', b: a });
  }
  return {
    title,
    vertices,
    labelKeys: ['S', ...baseNames, 'O'],
    faces,
    edges,
  };
}

function buildRegularPrismMesh(title: string, n: number, r = 1.05): SolidMeshDef {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const botPts = buildRegularPolygon(n, r, -1.0, Math.PI / n);
  const topPts = buildRegularPolygon(n, r, 1.0, Math.PI / n);
  const vertices: Record<string, Vec3> = {};
  const botNames: string[] = [];
  const topNames: string[] = [];
  for (let i = 0; i < n; i++) {
    const bk = letters[i];
    const tk = `${letters[i]}'`;
    vertices[bk] = botPts[i];
    vertices[tk] = topPts[i];
    botNames.push(bk);
    topNames.push(tk);
  }
  const faces: SolidFaceDef[] = [
    { vertices: [...botNames].reverse() },
    { vertices: [...topNames] },
  ];
  const edges: SolidEdgeDef[] = [];
  for (let i = 0; i < n; i++) {
    const b1 = botNames[i];
    const b2 = botNames[(i + 1) % n];
    const t1 = topNames[i];
    const t2 = topNames[(i + 1) % n];
    faces.push({ vertices: [b1, b2, t2, t1] });
    edges.push({ a: b1, b: b2 });
    edges.push({ a: t1, b: t2 });
    edges.push({ a: b1, b: t1 });
  }
  return {
    title,
    vertices,
    labelKeys: [...botNames, ...topNames],
    faces,
    edges,
  };
}

function buildPyramidFrustumMesh(title: string, n: number, rBot = 1.18, rTop = 0.62): SolidMeshDef {
  const letters = ['A', 'B', 'C', 'D'];
  const botPts = buildRegularPolygon(n, rBot, -0.95, Math.PI / n);
  const topPts = buildRegularPolygon(n, rTop, 0.95, Math.PI / n);
  const vertices: Record<string, Vec3> = {};
  const botNames: string[] = [];
  const topNames: string[] = [];
  for (let i = 0; i < n; i++) {
    const bk = letters[i];
    const tk = `${letters[i]}'`;
    vertices[bk] = botPts[i];
    vertices[tk] = topPts[i];
    botNames.push(bk);
    topNames.push(tk);
  }
  const faces: SolidFaceDef[] = [
    { vertices: [...botNames].reverse() },
    { vertices: [...topNames] },
  ];
  const edges: SolidEdgeDef[] = [];
  for (let i = 0; i < n; i++) {
    const b1 = botNames[i];
    const b2 = botNames[(i + 1) % n];
    const t1 = topNames[i];
    const t2 = topNames[(i + 1) % n];
    faces.push({ vertices: [b1, b2, t2, t1] });
    edges.push({ a: b1, b: b2 });
    edges.push({ a: t1, b: t2 });
    edges.push({ a: b1, b: t1 });
  }
  return {
    title,
    vertices,
    labelKeys: [...botNames, ...topNames],
    faces,
    edges,
  };
}

export function getSolidMesh(type: Geometry3DSolidType): SolidMeshDef {
  switch (type) {
    case 'cube': {
      const s = 1;
      return {
        title: GEOMETRY_3D_LABELS.cube,
        vertices: {
          A: { x: -s, y: -s, z: -s },
          B: { x: s, y: -s, z: -s },
          C: { x: s, y: -s, z: s },
          D: { x: -s, y: -s, z: s },
          "A'": { x: -s, y: s, z: -s },
          "B'": { x: s, y: s, z: -s },
          "C'": { x: s, y: s, z: s },
          "D'": { x: -s, y: s, z: s },
        },
        labelKeys: ['A', 'B', 'C', 'D', "A'", "B'", "C'", "D'"],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ["A'", "D'", "C'", "B'"] },
          { vertices: ['D', 'C', "C'", "D'"] },
          { vertices: ['B', 'A', "A'", "B'"] },
          { vertices: ['C', 'B', "B'", "C'"] },
          { vertices: ['A', 'D', "D'", "A'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "D'" }, { a: "D'", b: "A'" },
          { a: 'A', b: "A'" }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" }, { a: 'D', b: "D'" },
        ],
      };
    }

    case 'cuboid': {
      const rx = 1.35, ry = 0.85, rz = 0.95;
      return {
        title: GEOMETRY_3D_LABELS.cuboid,
        vertices: {
          A: { x: -rx, y: -ry, z: -rz },
          B: { x: rx, y: -ry, z: -rz },
          C: { x: rx, y: -ry, z: rz },
          D: { x: -rx, y: -ry, z: rz },
          "A'": { x: -rx, y: ry, z: -rz },
          "B'": { x: rx, y: ry, z: -rz },
          "C'": { x: rx, y: ry, z: rz },
          "D'": { x: -rx, y: ry, z: rz },
        },
        labelKeys: ['A', 'B', 'C', 'D', "A'", "B'", "C'", "D'"],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ["A'", "D'", "C'", "B'"] },
          { vertices: ['D', 'C', "C'", "D'"] },
          { vertices: ['B', 'A', "A'", "B'"] },
          { vertices: ['C', 'B', "B'", "C'"] },
          { vertices: ['A', 'D', "D'", "A'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "D'" }, { a: "D'", b: "A'" },
          { a: 'A', b: "A'" }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" }, { a: 'D', b: "D'" },
        ],
      };
    }

    case 'parallelepiped': {
      const shX = 0.45, shZ = 0.25;
      return {
        title: GEOMETRY_3D_LABELS.parallelepiped,
        vertices: {
          A: { x: -1.1, y: -0.9, z: -0.8 },
          B: { x: 0.9, y: -0.9, z: -0.8 },
          C: { x: 1.2, y: -0.9, z: 0.8 },
          D: { x: -0.8, y: -0.9, z: 0.8 },
          "A'": { x: -1.1 + shX, y: 0.95, z: -0.8 + shZ },
          "B'": { x: 0.9 + shX, y: 0.95, z: -0.8 + shZ },
          "C'": { x: 1.2 + shX, y: 0.95, z: 0.8 + shZ },
          "D'": { x: -0.8 + shX, y: 0.95, z: 0.8 + shZ },
        },
        labelKeys: ['A', 'B', 'C', 'D', "A'", "B'", "C'", "D'"],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ["A'", "D'", "C'", "B'"] },
          { vertices: ['D', 'C', "C'", "D'"] },
          { vertices: ['B', 'A', "A'", "B'"] },
          { vertices: ['C', 'B', "B'", "C'"] },
          { vertices: ['A', 'D', "D'", "A'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "D'" }, { a: "D'", b: "A'" },
          { a: 'A', b: "A'" }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" }, { a: 'D', b: "D'" },
        ],
      };
    }

    case 'triangular_prism':
      return {
        title: GEOMETRY_3D_LABELS.triangular_prism,
        vertices: {
          A: { x: -1.1, y: -1.0, z: 0.65 },
          B: { x: 1.1, y: -1.0, z: 0.65 },
          C: { x: 0.0, y: -1.0, z: -1.0 },
          "A'": { x: -1.1, y: 1.0, z: 0.65 },
          "B'": { x: 1.1, y: 1.0, z: 0.65 },
          "C'": { x: 0.0, y: 1.0, z: -1.0 },
        },
        labelKeys: ['A', 'B', 'C', "A'", "B'", "C'"],
        faces: [
          { vertices: ['A', 'C', 'B'] },
          { vertices: ["A'", "B'", "C'"] },
          { vertices: ['A', 'B', "B'", "A'"] },
          { vertices: ['B', 'C', "C'", "B'"] },
          { vertices: ['C', 'A', "A'", "C'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "A'" },
          { a: 'A', b: "A'" }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" },
        ],
      };

    case 'square_pyramid':
      return {
        title: GEOMETRY_3D_LABELS.square_pyramid,
        vertices: {
          S: { x: 0, y: 1.35, z: 0 },
          A: { x: -1.05, y: -0.95, z: -0.95 },
          B: { x: 1.05, y: -0.95, z: -0.95 },
          C: { x: 1.05, y: -0.95, z: 0.95 },
          D: { x: -1.05, y: -0.95, z: 0.95 },
          O: { x: 0, y: -0.95, z: 0 },
        },
        labelKeys: ['S', 'A', 'B', 'C', 'D', 'O'],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A' }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
          { a: 'S', b: 'O', forceDashed: true, accent: true },
          { a: 'A', b: 'C', forceDashed: true },
          { a: 'B', b: 'D', forceDashed: true },
        ],
      };

    case 'tetrahedron':
      return {
        title: GEOMETRY_3D_LABELS.tetrahedron,
        vertices: {
          S: { x: 0, y: 1.35, z: 0.1 },
          A: { x: -1.15, y: -0.9, z: 0.7 },
          B: { x: 1.15, y: -0.9, z: 0.7 },
          C: { x: 0.1, y: -0.9, z: -1.1 },
        },
        labelKeys: ['S', 'A', 'B', 'C'],
        faces: [
          { vertices: ['A', 'C', 'B'] },
          { vertices: ['S', 'A', 'B'] },
          { vertices: ['S', 'B', 'C'] },
          { vertices: ['S', 'C', 'A'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'A' },
          { a: 'S', b: 'A' }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' },
        ],
      };

    case 'cylinder':
      return {
        title: GEOMETRY_3D_LABELS.cylinder,
        curved: 'cylinder',
        vertices: {
          O: { x: 0, y: -1.05, z: 0 },
          "O'": { x: 0, y: 1.05, z: 0 },
          A: { x: 1.0, y: -1.05, z: 0 },
          "A'": { x: 1.0, y: 1.05, z: 0 },
        },
        labelKeys: ['O', "O'", 'A', "A'"],
        faces: [],
        edges: [
          { a: 'O', b: "O'", forceDashed: true, accent: true },
          { a: 'O', b: 'A', forceDashed: true },
        ],
      };

    case 'cone':
      return {
        title: GEOMETRY_3D_LABELS.cone,
        curved: 'cone',
        vertices: {
          S: { x: 0, y: 1.35, z: 0 },
          O: { x: 0, y: -0.95, z: 0 },
          A: { x: 1.05, y: -0.95, z: 0 },
        },
        labelKeys: ['S', 'O', 'A'],
        faces: [],
        edges: [
          { a: 'S', b: 'O', forceDashed: true, accent: true },
          { a: 'O', b: 'A', forceDashed: true },
        ],
      };

    case 'sphere':
      return {
        title: GEOMETRY_3D_LABELS.sphere,
        curved: 'sphere',
        vertices: {
          O: { x: 0, y: 0, z: 0 },
          R: { x: 1.15, y: 0, z: 0 },
        },
        labelKeys: ['O', 'R'],
        faces: [],
        edges: [{ a: 'O', b: 'R', forceDashed: true, accent: true }],
      };

    case 'plane':
      return {
        title: GEOMETRY_3D_LABELS.plane,
        vertices: {
          P1: { x: -1.45, y: -0.1, z: -0.95 },
          P2: { x: 1.25, y: -0.1, z: -0.95 },
          P3: { x: 1.55, y: -0.1, z: 0.95 },
          P4: { x: -1.15, y: -0.1, z: 0.95 },
          A: { x: -0.45, y: -0.1, z: 0.25 },
          B: { x: 0.55, y: -0.1, z: -0.25 },
          n: { x: 0, y: 1.05, z: 0 },
          O: { x: 0, y: -0.1, z: 0 },
        },
        labelKeys: ['A', 'B', 'O', 'n'],
        faces: [{ vertices: ['P1', 'P2', 'P3', 'P4'], accent: true, doubleSided: true }],
        edges: [
          { a: 'P1', b: 'P2' }, { a: 'P2', b: 'P3' }, { a: 'P3', b: 'P4' }, { a: 'P4', b: 'P1' },
          { a: 'A', b: 'B' },
          { a: 'O', b: 'n', accent: true, arrow: true },
        ],
      };

    case 'space_line':
      return {
        title: GEOMETRY_3D_LABELS.space_line,
        vertices: {
          P1: { x: -1.4, y: -0.5, z: -0.95 },
          P2: { x: 1.3, y: -0.5, z: -0.95 },
          P3: { x: 1.5, y: -0.5, z: 0.95 },
          P4: { x: -1.2, y: -0.5, z: 0.95 },
          M: { x: -0.9, y: 1.1, z: -0.3 },
          I: { x: 0.1, y: -0.5, z: 0.05 },
          N: { x: 0.7, y: -1.35, z: 0.25 },
          H: { x: -0.9, y: -0.5, z: -0.3 },
        },
        labelKeys: ['M', 'I', 'H'],
        faces: [{ vertices: ['P1', 'P2', 'P3', 'P4'], doubleSided: true }],
        edges: [
          { a: 'P1', b: 'P2' }, { a: 'P2', b: 'P3' }, { a: 'P3', b: 'P4' }, { a: 'P4', b: 'P1' },
          { a: 'M', b: 'I', accent: true },
          { a: 'I', b: 'N', forceDashed: true, accent: true },
          { a: 'M', b: 'H', forceDashed: true },
          { a: 'H', b: 'I', forceDashed: true },
        ],
      };

    case 'intersection_line':
      return {
        title: GEOMETRY_3D_LABELS.intersection_line,
        vertices: {
          A: { x: -1.4, y: -0.55, z: 0 },
          B: { x: 1.4, y: -0.55, z: 0 },
          P3: { x: 1.4, y: -0.55, z: 1.15 },
          P4: { x: -1.4, y: -0.55, z: 1.15 },
          Q3: { x: 1.4, y: 1.05, z: -0.75 },
          Q4: { x: -1.4, y: 1.05, z: -0.75 },
        },
        labelKeys: ['A', 'B'],
        faces: [
          { vertices: ['A', 'B', 'P3', 'P4'], doubleSided: true },
          { vertices: ['A', 'B', 'Q3', 'Q4'], accent: true, doubleSided: true },
        ],
        edges: [
          { a: 'A', b: 'B', accent: true },
          { a: 'B', b: 'P3' }, { a: 'P3', b: 'P4' }, { a: 'P4', b: 'A' },
          { a: 'B', b: 'Q3' }, { a: 'Q3', b: 'Q4' }, { a: 'Q4', b: 'A' },
        ],
      };

    case 'cross_section':
      return {
        title: GEOMETRY_3D_LABELS.cross_section,
        vertices: {
          S: { x: 0, y: 1.35, z: 0 },
          A: { x: -1.05, y: -0.95, z: -0.95 },
          B: { x: 1.05, y: -0.95, z: -0.95 },
          C: { x: 1.05, y: -0.95, z: 0.95 },
          D: { x: -1.05, y: -0.95, z: 0.95 },
          M: { x: -0.525, y: 0.2, z: -0.475 },
          N: { x: 0.525, y: 0.2, z: -0.475 },
          P: { x: 0.525, y: 0.2, z: 0.475 },
          Q: { x: -0.525, y: 0.2, z: 0.475 },
        },
        labelKeys: ['S', 'A', 'B', 'C', 'D', 'M', 'N', 'P', 'Q'],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
          { vertices: ['M', 'N', 'P', 'Q'], accent: true, doubleSided: true },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A' }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
          { a: 'M', b: 'N', accent: true }, { a: 'N', b: 'P', accent: true },
          { a: 'P', b: 'Q', accent: true }, { a: 'Q', b: 'M', accent: true },
        ],
      };

    case 'oxyz_axes':
      return {
        title: GEOMETRY_3D_LABELS.oxyz_axes,
        vertices: {
          O: { x: 0, y: 0, z: 0 },
          x: { x: 1.55, y: 0, z: 0 },
          y: { x: 0, y: 0, z: 1.55 },
          z: { x: 0, y: 1.55, z: 0 },
          M: { x: 0.95, y: 1.0, z: 0.85 },
          Mx: { x: 0.95, y: 0, z: 0 },
          My: { x: 0, y: 0, z: 0.85 },
          Mz: { x: 0, y: 1.0, z: 0 },
          Mxy: { x: 0.95, y: 0, z: 0.85 },
        },
        labelKeys: ['O', 'x', 'y', 'z', 'M'],
        faces: [],
        edges: [
          { a: 'O', b: 'x', arrow: true },
          { a: 'O', b: 'y', arrow: true },
          { a: 'O', b: 'z', arrow: true },
          { a: 'O', b: 'M', accent: true, arrow: true },
          { a: 'Mx', b: 'Mxy', forceDashed: true },
          { a: 'My', b: 'Mxy', forceDashed: true },
          { a: 'Mxy', b: 'M', forceDashed: true },
          { a: 'Mz', b: 'M', forceDashed: true },
        ],
      };

    // === 18 NEW DISTINCT STUDIO 3D MODELS ===
    case 'regular_triangular_pyramid':
      return buildRegularPyramidMesh(GEOMETRY_3D_LABELS.regular_triangular_pyramid, 3, 1.2);

    case 'right_triangular_pyramid':
      return {
        title: GEOMETRY_3D_LABELS.right_triangular_pyramid,
        vertices: {
          S: { x: -1.0, y: 1.35, z: 0.65 },
          A: { x: -1.0, y: -0.95, z: 0.65 },
          B: { x: 1.15, y: -0.95, z: 0.65 },
          C: { x: -0.2, y: -0.95, z: -1.05 },
        },
        labelKeys: ['S', 'A', 'B', 'C'],
        faces: [
          { vertices: ['A', 'C', 'B'] },
          { vertices: ['S', 'A', 'B'] },
          { vertices: ['S', 'B', 'C'] },
          { vertices: ['S', 'C', 'A'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'A' },
          { a: 'S', b: 'A', accent: true }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' },
        ],
      };

    case 'right_square_pyramid':
      return {
        title: GEOMETRY_3D_LABELS.right_square_pyramid,
        vertices: {
          S: { x: -1.0, y: 1.35, z: -0.9 },
          A: { x: -1.0, y: -0.95, z: -0.9 },
          B: { x: 1.0, y: -0.95, z: -0.9 },
          C: { x: 1.0, y: -0.95, z: 0.9 },
          D: { x: -1.0, y: -0.95, z: 0.9 },
        },
        labelKeys: ['S', 'A', 'B', 'C', 'D'],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A', accent: true }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
        ],
      };

    case 'rectangular_pyramid':
      return {
        title: GEOMETRY_3D_LABELS.rectangular_pyramid,
        vertices: {
          S: { x: -0.35, y: 1.3, z: -0.2 },
          A: { x: -1.3, y: -0.95, z: -0.8 },
          B: { x: 1.3, y: -0.95, z: -0.8 },
          C: { x: 1.3, y: -0.95, z: 0.8 },
          D: { x: -1.3, y: -0.95, z: 0.8 },
          H: { x: -0.35, y: -0.95, z: -0.2 },
        },
        labelKeys: ['S', 'A', 'B', 'C', 'D', 'H'],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A' }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
          { a: 'S', b: 'H', forceDashed: true, accent: true },
        ],
      };

    case 'trapezoid_pyramid':
      return {
        title: GEOMETRY_3D_LABELS.trapezoid_pyramid,
        vertices: {
          S: { x: -0.95, y: 1.35, z: -0.65 },
          A: { x: -0.95, y: -0.95, z: -0.65 },
          B: { x: 1.25, y: -0.95, z: -0.65 },
          C: { x: 0.65, y: -0.95, z: 0.9 },
          D: { x: -0.95, y: -0.95, z: 0.9 },
        },
        labelKeys: ['S', 'A', 'B', 'C', 'D'],
        faces: [
          { vertices: ['A', 'B', 'C', 'D'] },
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A', accent: true }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
        ],
      };

    case 'pentagonal_pyramid':
      return buildRegularPyramidMesh(GEOMETRY_3D_LABELS.pentagonal_pyramid, 5, 1.15);

    case 'hexagonal_pyramid':
      return buildRegularPyramidMesh(GEOMETRY_3D_LABELS.hexagonal_pyramid, 6, 1.15);

    case 'regular_tetrahedron': {
      const a = 1.1;
      return {
        title: GEOMETRY_3D_LABELS.regular_tetrahedron,
        vertices: {
          A: { x: 0, y: 1.25, z: 0 },
          B: { x: -a, y: -0.85, z: 0.65 },
          C: { x: a, y: -0.85, z: 0.65 },
          D: { x: 0, y: -0.85, z: -1.15 },
          G: { x: 0, y: -0.85, z: 0.05 },
        },
        labelKeys: ['A', 'B', 'C', 'D', 'G'],
        faces: [
          { vertices: ['B', 'D', 'C'] },
          { vertices: ['A', 'B', 'C'] },
          { vertices: ['A', 'C', 'D'] },
          { vertices: ['A', 'D', 'B'] },
        ],
        edges: [
          { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'B' },
          { a: 'A', b: 'B' }, { a: 'A', b: 'C' }, { a: 'A', b: 'D' },
          { a: 'A', b: 'G', forceDashed: true, accent: true },
        ],
      };
    }

    case 'right_triangular_prism':
      return {
        title: GEOMETRY_3D_LABELS.right_triangular_prism,
        vertices: {
          A: { x: -1.05, y: -1.0, z: -0.75 },
          B: { x: 1.15, y: -1.0, z: -0.75 },
          C: { x: -1.05, y: -1.0, z: 0.95 },
          "A'": { x: -1.05, y: 1.0, z: -0.75 },
          "B'": { x: 1.15, y: 1.0, z: -0.75 },
          "C'": { x: -1.05, y: 1.0, z: 0.95 },
        },
        labelKeys: ['A', 'B', 'C', "A'", "B'", "C'"],
        faces: [
          { vertices: ['A', 'B', 'C'] },
          { vertices: ["A'", "C'", "B'"] },
          { vertices: ['A', 'B', "B'", "A'"] },
          { vertices: ['B', 'C', "C'", "B'"] },
          { vertices: ['C', 'A', "A'", "C'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "A'" },
          { a: 'A', b: "A'", accent: true }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" },
        ],
      };

    case 'oblique_triangular_prism':
      return {
        title: GEOMETRY_3D_LABELS.oblique_triangular_prism,
        vertices: {
          A: { x: -1.1, y: -1.0, z: 0.65 },
          B: { x: 0.9, y: -1.0, z: 0.65 },
          C: { x: -0.1, y: -1.0, z: -0.95 },
          "A'": { x: -0.55, y: 1.0, z: 0.9 },
          "B'": { x: 1.45, y: 1.0, z: 0.9 },
          "C'": { x: 0.45, y: 1.0, z: -0.7 },
          H: { x: -0.55, y: -1.0, z: 0.9 },
        },
        labelKeys: ['A', 'B', 'C', "A'", "B'", "C'", 'H'],
        faces: [
          { vertices: ['A', 'C', 'B'] },
          { vertices: ["A'", "B'", "C'"] },
          { vertices: ['A', 'B', "B'", "A'"] },
          { vertices: ['B', 'C', "C'", "B'"] },
          { vertices: ['C', 'A', "A'", "C'"] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'A' },
          { a: "A'", b: "B'" }, { a: "B'", b: "C'" }, { a: "C'", b: "A'" },
          { a: 'A', b: "A'" }, { a: 'B', b: "B'" }, { a: 'C', b: "C'" },
          { a: "A'", b: 'H', forceDashed: true, accent: true },
        ],
      };

    case 'regular_pentagonal_prism':
      return buildRegularPrismMesh(GEOMETRY_3D_LABELS.regular_pentagonal_prism, 5, 1.05);

    case 'regular_hexagonal_prism':
      return buildRegularPrismMesh(GEOMETRY_3D_LABELS.regular_hexagonal_prism, 6, 1.05);

    case 'pyramid_frustum_square':
      return buildPyramidFrustumMesh(GEOMETRY_3D_LABELS.pyramid_frustum_square, 4, 1.2, 0.65);

    case 'pyramid_frustum_triangle':
      return buildPyramidFrustumMesh(GEOMETRY_3D_LABELS.pyramid_frustum_triangle, 3, 1.25, 0.65);

    case 'cone_frustum':
      return {
        title: GEOMETRY_3D_LABELS.cone_frustum,
        curved: 'cone_frustum',
        vertices: {
          O: { x: 0, y: -0.95, z: 0 },
          "O'": { x: 0, y: 0.95, z: 0 },
          A: { x: 1.15, y: -0.95, z: 0 },
          "A'": { x: 0.62, y: 0.95, z: 0 },
        },
        labelKeys: ['O', "O'", 'A', "A'"],
        faces: [],
        edges: [
          { a: 'O', b: "O'", forceDashed: true, accent: true },
          { a: 'O', b: 'A', forceDashed: true },
          { a: "O'", b: "A'", forceDashed: true },
        ],
      };

    case 'regular_octahedron': {
      const r = 1.22;
      return {
        title: GEOMETRY_3D_LABELS.regular_octahedron,
        vertices: {
          S: { x: 0, y: r, z: 0 },
          "S'": { x: 0, y: -r, z: 0 },
          A: { x: -r * 0.72, y: 0, z: -r * 0.72 },
          B: { x: r * 0.72, y: 0, z: -r * 0.72 },
          C: { x: r * 0.72, y: 0, z: r * 0.72 },
          D: { x: -r * 0.72, y: 0, z: r * 0.72 },
        },
        labelKeys: ['S', "S'", 'A', 'B', 'C', 'D'],
        faces: [
          { vertices: ['S', 'D', 'C'] },
          { vertices: ['S', 'C', 'B'] },
          { vertices: ['S', 'B', 'A'] },
          { vertices: ['S', 'A', 'D'] },
          { vertices: ["S'", 'C', 'D'] },
          { vertices: ["S'", 'B', 'C'] },
          { vertices: ["S'", 'A', 'B'] },
          { vertices: ["S'", 'D', 'A'] },
        ],
        edges: [
          { a: 'A', b: 'B' }, { a: 'B', b: 'C' }, { a: 'C', b: 'D' }, { a: 'D', b: 'A' },
          { a: 'S', b: 'A' }, { a: 'S', b: 'B' }, { a: 'S', b: 'C' }, { a: 'S', b: 'D' },
          { a: "S'", b: 'A' }, { a: "S'", b: 'B' }, { a: "S'", b: 'C' }, { a: "S'", b: 'D' },
        ],
      };
    }

    case 'sphere_cutting_plane':
      return {
        title: GEOMETRY_3D_LABELS.sphere_cutting_plane,
        curved: 'sphere_cut',
        vertices: {
          O: { x: 0, y: 0, z: 0 },
          H: { x: 0, y: 0.58, z: 0 },
          M: { x: 0.99, y: 0.58, z: 0 },
        },
        labelKeys: ['O', 'H', 'M'],
        faces: [],
        edges: [
          { a: 'O', b: 'H', forceDashed: true, accent: true },
          { a: 'H', b: 'M', forceDashed: true, accent: true },
          { a: 'O', b: 'M', forceDashed: true },
        ],
      };

    case 'cone_axial_section':
      return {
        title: GEOMETRY_3D_LABELS.cone_axial_section,
        curved: 'cone_axial',
        vertices: {
          S: { x: 0, y: 1.35, z: 0 },
          O: { x: 0, y: -0.95, z: 0 },
          A: { x: -1.05, y: -0.95, z: 0 },
          B: { x: 1.05, y: -0.95, z: 0 },
        },
        labelKeys: ['S', 'O', 'A', 'B'],
        faces: [{ vertices: ['S', 'A', 'B'], accent: true, doubleSided: true }],
        edges: [
          { a: 'S', b: 'O', forceDashed: true, accent: true },
          { a: 'A', b: 'B', forceDashed: true, accent: true },
          { a: 'S', b: 'A', accent: true },
          { a: 'S', b: 'B', accent: true },
        ],
      };
  }
}

// ============================================================================
// REAL GEOMETRIC CONSTRUCTIONS & PLANE-POLYHEDRON CROSS-SECTION SOLVER
// ============================================================================
export function resolveMeshWithConstructions(state: Geometry3DState): {
  mesh: SolidMeshDef;
  slicePolygon: Vec3[];
} {
  const base = getSolidMesh(state.solidType);
  const vertices: Record<string, Vec3> = { ...base.vertices };
  const labelKeys: string[] = [...base.labelKeys];
  const edges: SolidEdgeDef[] = [...base.edges];
  const faces: SolidFaceDef[] = [...base.faces];

  // Resolve teacher-constructed custom points (midpoint, centroid, altitude foot, ratio division)
  for (const pt of state.customPoints || []) {
    const pos = computeCustomPoint3D(pt, vertices);
    if (!pos) continue;
    vertices[pt.label] = pos;
    if (!labelKeys.includes(pt.label)) labelKeys.push(pt.label);
  }

  for (const seg of state.customSegments || []) {
    if (vertices[seg.a] && vertices[seg.b]) {
      edges.push({
        a: seg.a,
        b: seg.b,
        forceDashed: seg.dashed,
        accent: seg.accent !== false,
      });
    }
  }

  // Real mathematical plane-polyhedron cross-section calculation
  let slicePolygon: Vec3[] = [];
  if (state.slicePlane?.enabled && edges.length > 0 && !base.curved) {
    slicePolygon = computePolyhedronCrossSection(vertices, edges, state.slicePlane);
    if (slicePolygon.length >= 3) {
      const sliceKeys: string[] = [];
      slicePolygon.forEach((p, idx) => {
        const key = `T${idx + 1}`;
        vertices[key] = p;
        sliceKeys.push(key);
        if (!labelKeys.includes(key)) labelKeys.push(key);
      });
      faces.push({ vertices: sliceKeys, accent: true, doubleSided: true });
      for (let i = 0; i < sliceKeys.length; i++) {
        edges.push({
          a: sliceKeys[i],
          b: sliceKeys[(i + 1) % sliceKeys.length],
          accent: true,
        });
      }
    }
  }

  return {
    mesh: { ...base, vertices, labelKeys, edges, faces },
    slicePolygon,
  };
}

function computeCustomPoint3D(
  pt: Geometry3DCustomPoint,
  vertices: Record<string, Vec3>
): Vec3 | null {
  const pts = pt.refs.map((k) => vertices[k]).filter(Boolean);
  if (pt.kind === 'midpoint' && pts.length >= 2) {
    return {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2,
      z: (pts[0].z + pts[1].z) / 2,
    };
  }
  if (pt.kind === 'centroid' && pts.length >= 3) {
    return {
      x: (pts[0].x + pts[1].x + pts[2].x) / 3,
      y: (pts[0].y + pts[1].y + pts[2].y) / 3,
      z: (pts[0].z + pts[1].z + pts[2].z) / 3,
    };
  }
  if (pt.kind === 'ratio' && pts.length >= 2) {
    const t = Math.max(0.05, Math.min(0.95, pt.ratio ?? 0.3333));
    return {
      x: pts[0].x + (pts[1].x - pts[0].x) * t,
      y: pts[0].y + (pts[1].y - pts[0].y) * t,
      z: pts[0].z + (pts[1].z - pts[0].z) * t,
    };
  }
  if (pt.kind === 'altitude_foot' && pts.length >= 3) {
    // Orthogonal projection of pts[0] onto segment pts[1]..pts[2] (or onto plane pts[1],pts[2],pts[3] if 4 refs)
    if (pts.length >= 4) {
      const p = pts[0];
      const a = pts[1];
      const u = sub3(pts[2], a);
      const v = sub3(pts[3], a);
      const n = cross3(u, v);
      const nLenSq = dot3(n, n);
      if (nLenSq < 1e-8) return null;
      const dist = dot3(sub3(p, a), n) / nLenSq;
      return { x: p.x - n.x * dist, y: p.y - n.y * dist, z: p.z - n.z * dist };
    }
    const p = pts[0];
    const a = pts[1];
    const ab = sub3(pts[2], a);
    const abLenSq = dot3(ab, ab);
    if (abLenSq < 1e-8) return null;
    const t = dot3(sub3(p, a), ab) / abLenSq;
    return { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t };
  }
  return null;
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(a: Vec3): Vec3 {
  const len = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / len, y: a.y / len, z: a.z / len };
}

/**
 * Exact plane-polyhedron cross-section computation:
 * Intersects every solid edge with plane n·X = offset, deduplicates points,
 * and sorts them cyclically around the section centroid in the plane's local 2D basis.
 */
export function computePolyhedronCrossSection(
  vertices: Record<string, Vec3>,
  edges: SolidEdgeDef[],
  plane: Geometry3DSlicePlane
): Vec3[] {
  const n = norm3({ x: plane.nx || 0, y: plane.ny || 1, z: plane.nz || 0 });
  const d = plane.offset;
  const rawPts: Vec3[] = [];

  for (const e of edges) {
    if (e.forceDashed) continue;
    const p1 = vertices[e.a];
    const p2 = vertices[e.b];
    if (!p1 || !p2) continue;
    const f1 = dot3(n, p1) - d;
    const f2 = dot3(n, p2) - d;
    if (Math.abs(f1) < 1e-6 && Math.abs(f2) < 1e-6) {
      rawPts.push(p1, p2);
    } else if (f1 * f2 <= 1e-8 && Math.abs(f2 - f1) > 1e-7) {
      const t = -f1 / (f2 - f1);
      if (t >= -1e-5 && t <= 1 + 1e-5) {
        const clamped = Math.max(0, Math.min(1, t));
        rawPts.push({
          x: p1.x + (p2.x - p1.x) * clamped,
          y: p1.y + (p2.y - p1.y) * clamped,
          z: p1.z + (p2.z - p1.z) * clamped,
        });
      }
    }
  }

  // Deduplicate nearby vertices
  const unique: Vec3[] = [];
  for (const p of rawPts) {
    if (!unique.some((u) => Math.hypot(u.x - p.x, u.y - p.y, u.z - p.z) < 0.02)) {
      unique.push(p);
    }
  }
  if (unique.length < 3) return [];

  // Order cyclically in plane basis (u, v)
  const center: Vec3 = {
    x: unique.reduce((s, p) => s + p.x, 0) / unique.length,
    y: unique.reduce((s, p) => s + p.y, 0) / unique.length,
    z: unique.reduce((s, p) => s + p.z, 0) / unique.length,
  };
  const ref = Math.abs(n.x) < 0.85 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const uAxis = norm3(cross3(n, ref));
  const vAxis = cross3(n, uAxis);

  unique.sort((a, b) => {
    const da = sub3(a, center);
    const db = sub3(b, center);
    const angA = Math.atan2(dot3(da, vAxis), dot3(da, uAxis));
    const angB = Math.atan2(dot3(db, vAxis), dot3(db, uAxis));
    return angA - angB;
  });

  return unique;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function rotatePoint(p: Vec3, azRad: number, elRad: number): Vec3 {
  const cosA = Math.cos(azRad);
  const sinA = Math.sin(azRad);
  const x1 = p.x * cosA + p.z * sinA;
  const z1 = -p.x * sinA + p.z * cosA;
  const cosE = Math.cos(elRad);
  const sinE = Math.sin(elRad);
  const y2 = p.y * cosE - z1 * sinE;
  const z2 = p.y * sinE + z1 * cosE;
  return { x: x1, y: y2, z: z2 };
}

function projectPoint(rot: Vec3, cx: number, cy: number, scale: number): { sx: number; sy: number } {
  const camDist = 6.8;
  const factor = camDist / Math.max(1.5, camDist - rot.z);
  return {
    sx: cx + rot.x * scale * factor,
    sy: cy - rot.y * scale * factor,
  };
}

function faceSignedArea2D(pts: Array<{ sx: number; sy: number }>): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a.sx * b.sy - b.sx * a.sy;
  }
  return area / 2;
}

function computeHiddenEdgeFlags(
  mesh: SolidMeshDef,
  projected: Record<string, { sx: number; sy: number }>
): { faceVisible: boolean[]; edgeHidden: boolean[] } {
  const faceVisible: boolean[] = mesh.faces.map((f) => {
    if (f.doubleSided) return true;
    const pts = f.vertices.map((vk) => projected[vk]).filter(Boolean);
    if (pts.length < 3) return true;
    return faceSignedArea2D(pts) < 0;
  });

  const nonDoubleFaces = mesh.faces
    .map((f, idx) => ({ f, idx }))
    .filter(({ f }) => !f.doubleSided);

  const edgeHidden: boolean[] = mesh.edges.map((e) => {
    if (e.forceDashed) return true;
    if (nonDoubleFaces.length === 0) return false;
    const adj = nonDoubleFaces.filter(
      ({ f }) => f.vertices.includes(e.a) && f.vertices.includes(e.b)
    );
    if (adj.length === 0) return false;
    return !adj.some(({ idx }) => faceVisible[idx]);
  });

  return { faceVisible, edgeHidden };
}

function renderCustomMarksSvg(
  marks: Geometry3DCustomMark[],
  projected: Record<string, { sx: number; sy: number }>,
  accentColor: string
): string {
  const out: string[] = [];
  for (const m of marks) {
    const [k1, kv, k2] = m.vertices;
    const p1 = projected[k1];
    const pv = projected[kv];
    const p2 = projected[k2];
    if (!p1 || !pv || !p2) continue;

    const u1x = p1.sx - pv.sx;
    const u1y = p1.sy - pv.sy;
    const l1 = Math.hypot(u1x, u1y) || 1;
    const u2x = p2.sx - pv.sx;
    const u2y = p2.sy - pv.sy;
    const l2 = Math.hypot(u2x, u2y) || 1;
    const d = 14;
    const ax = pv.sx + (u1x / l1) * d;
    const ay = pv.sy + (u1y / l1) * d;
    const bx = pv.sx + (u2x / l2) * d;
    const by = pv.sy + (u2y / l2) * d;

    if (m.kind === 'right_angle') {
      const cx = ax + (u2x / l2) * d;
      const cy = ay + (u2y / l2) * d;
      out.push(
        `<polyline points="${ax.toFixed(1)},${ay.toFixed(1)} ${cx.toFixed(1)},${cy.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}" fill="none" stroke="${escapeXml(accentColor)}" stroke-width="1.6" />`
      );
    } else if (m.kind === 'angle') {
      out.push(
        `<path d="M ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${((ax + bx) / 2 + (u1x / l1 + u2x / l2) * 3).toFixed(1)} ${((ay + by) / 2 + (u1y / l1 + u2y / l2) * 3).toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}" fill="none" stroke="${escapeXml(accentColor)}" stroke-width="1.6" />`
      );
    } else if (m.kind === 'parallel') {
      // Double chevron tick on midpoint of k1-kv
      const mx = (p1.sx + pv.sx) / 2;
      const my = (p1.sy + pv.sy) / 2;
      out.push(
        `<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="3.2" fill="none" stroke="${escapeXml(accentColor)}" stroke-width="1.5" />`
      );
    }
  }
  return out.join('\n  ');
}

export function renderGeometry3DToSvg(
  state: Geometry3DState,
  width = 520,
  height = 420
): string {
  const { mesh } = resolveMeshWithConstructions(state);
  const azRad = (state.azimuthDeg * Math.PI) / 180;
  const elRad = (state.elevationDeg * Math.PI) / 180;
  const cx = width / 2;
  const cy = height / 2 + 8;
  const scale = Math.min(width, height) * 0.28 * (state.zoom || 1);

  const rotated: Record<string, Vec3> = {};
  const projected: Record<string, { sx: number; sy: number }> = {};

  for (const [k, v] of Object.entries(mesh.vertices)) {
    rotated[k] = rotatePoint(v, azRad, elRad);
    projected[k] = projectPoint(rotated[k], cx, cy, scale);
  }

  const { faceVisible, edgeHidden } = computeHiddenEdgeFlags(mesh, projected);

  const facesSvg = state.showFacesFill
    ? mesh.faces
        .map((f, idx) => ({
          f,
          visible: faceVisible[idx],
          avgZ: f.vertices.reduce((s, vk) => s + (rotated[vk]?.z ?? 0), 0) / f.vertices.length,
        }))
        .sort((a, b) => a.avgZ - b.avgZ)
        .map(({ f }) => {
          const pts = f.vertices
            .filter((vk) => projected[vk])
            .map((vk) => `${projected[vk].sx.toFixed(1)},${projected[vk].sy.toFixed(1)}`)
            .join(' ');
          const fill = f.accent ? state.accentColor || '#2563eb' : '#cbd5e1';
          const opacity = f.accent ? 0.24 : 0.16;
          return `<polygon points="${pts}" fill="${escapeXml(fill)}" fill-opacity="${opacity}" stroke="none" />`;
        })
        .join('\n  ')
    : '';

  // Curved surfaces (cylinder, cone, cone_frustum, cone_axial, sphere, sphere_cut)
  let curvedSvg = '';
  const sColor = escapeXml(state.strokeColor || '#0f172a');
  const aColor = escapeXml(state.accentColor || '#2563eb');

  if (
    mesh.curved === 'cylinder' ||
    mesh.curved === 'cone' ||
    mesh.curved === 'cone_frustum' ||
    mesh.curved === 'cone_axial'
  ) {
    const rBot = mesh.curved === 'cylinder' ? 1.0 : mesh.curved === 'cone_frustum' ? 1.15 : 1.05;
    const rTop = mesh.curved === 'cylinder' ? 1.0 : mesh.curved === 'cone_frustum' ? 0.62 : 0;
    const yBot = mesh.curved === 'cylinder' ? -1.05 : -0.95;
    const yTop = mesh.curved === 'cylinder' ? 1.05 : 0.95;
    const steps = 64;
    const botFront: string[] = [];
    const botBack: string[] = [];
    const topPts: string[] = [];

    let leftPt = { sx: Infinity, sy: 0 };
    let rightPt = { sx: -Infinity, sy: 0 };
    let topLeft = { sx: Infinity, sy: 0 };
    let topRight = { sx: -Infinity, sy: 0 };
    const botCenterZ = rotatePoint({ x: 0, y: yBot, z: 0 }, azRad, elRad).z;

    for (let i = 0; i <= steps; i++) {
      const th = (i / steps) * Math.PI * 2;
      const bp = rotatePoint({ x: rBot * Math.cos(th), y: yBot, z: rBot * Math.sin(th) }, azRad, elRad);
      const bProj = projectPoint(bp, cx, cy, scale);
      if (bProj.sx < leftPt.sx) leftPt = bProj;
      if (bProj.sx > rightPt.sx) rightPt = bProj;
      const coord = `${bProj.sx.toFixed(1)},${bProj.sy.toFixed(1)}`;
      if (bp.z >= botCenterZ) botFront.push(coord);
      else botBack.push(coord);

      if (rTop > 0) {
        const tp = rotatePoint({ x: rTop * Math.cos(th), y: yTop, z: rTop * Math.sin(th) }, azRad, elRad);
        const tProj = projectPoint(tp, cx, cy, scale);
        if (tProj.sx < topLeft.sx) topLeft = tProj;
        if (tProj.sx > topRight.sx) topRight = tProj;
        topPts.push(`${tProj.sx.toFixed(1)},${tProj.sy.toFixed(1)}`);
      }
    }

    if (rTop > 0) {
      if (state.showFacesFill) {
        curvedSvg += `<polygon points="${topLeft.sx.toFixed(1)},${topLeft.sy.toFixed(1)} ${topRight.sx.toFixed(1)},${topRight.sy.toFixed(1)} ${rightPt.sx.toFixed(1)},${rightPt.sy.toFixed(1)} ${leftPt.sx.toFixed(1)},${leftPt.sy.toFixed(1)}" fill="#cbd5e1" fill-opacity="0.18" />`;
      }
      curvedSvg += `<polygon points="${topPts.join(' ')}" fill="${state.showFacesFill ? '#e2e8f0' : 'none'}" fill-opacity="0.32" stroke="${sColor}" stroke-width="2" />`;
      curvedSvg += `<line x1="${topLeft.sx.toFixed(1)}" y1="${topLeft.sy.toFixed(1)}" x2="${leftPt.sx.toFixed(1)}" y2="${leftPt.sy.toFixed(1)}" stroke="${sColor}" stroke-width="2" />`;
      curvedSvg += `<line x1="${topRight.sx.toFixed(1)}" y1="${topRight.sy.toFixed(1)}" x2="${rightPt.sx.toFixed(1)}" y2="${rightPt.sy.toFixed(1)}" stroke="${sColor}" stroke-width="2" />`;
    } else {
      const apex = projected.S;
      if (state.showFacesFill) {
        curvedSvg += `<polygon points="${apex.sx.toFixed(1)},${apex.sy.toFixed(1)} ${leftPt.sx.toFixed(1)},${leftPt.sy.toFixed(1)} ${rightPt.sx.toFixed(1)},${rightPt.sy.toFixed(1)}" fill="#cbd5e1" fill-opacity="0.2" />`;
      }
      curvedSvg += `<line x1="${apex.sx.toFixed(1)}" y1="${apex.sy.toFixed(1)}" x2="${leftPt.sx.toFixed(1)}" y2="${leftPt.sy.toFixed(1)}" stroke="${sColor}" stroke-width="2" />`;
      curvedSvg += `<line x1="${apex.sx.toFixed(1)}" y1="${apex.sy.toFixed(1)}" x2="${rightPt.sx.toFixed(1)}" y2="${rightPt.sy.toFixed(1)}" stroke="${sColor}" stroke-width="2" />`;
    }

    if (botFront.length > 1) {
      curvedSvg += `<polyline points="${botFront.join(' ')}" fill="none" stroke="${sColor}" stroke-width="2" />`;
    }
    if (botBack.length > 1 && state.showHiddenEdges) {
      curvedSvg += `<polyline points="${botBack.join(' ')}" fill="none" stroke="${sColor}" stroke-width="1.6" stroke-dasharray="6 5" opacity="0.78" />`;
    }
  } else if (mesh.curved === 'sphere' || mesh.curved === 'sphere_cut') {
    const radPx = 1.15 * scale;
    const oProj = projected.O;
    curvedSvg += `<circle cx="${oProj.sx.toFixed(1)}" cy="${oProj.sy.toFixed(1)}" r="${radPx.toFixed(1)}" fill="${state.showFacesFill ? '#e0f2fe' : 'none'}" fill-opacity="0.35" stroke="${sColor}" stroke-width="2.1" />`;
    const ry = Math.max(8, Math.abs(Math.sin(elRad)) * radPx);
    curvedSvg += `<path d="M ${(oProj.sx - radPx).toFixed(1)} ${oProj.sy.toFixed(1)} A ${radPx.toFixed(1)} ${ry.toFixed(1)} 0 0 0 ${(oProj.sx + radPx).toFixed(1)} ${oProj.sy.toFixed(1)}" fill="none" stroke="${sColor}" stroke-width="1.7" />`;
    if (state.showHiddenEdges) {
      curvedSvg += `<path d="M ${(oProj.sx - radPx).toFixed(1)} ${oProj.sy.toFixed(1)} A ${radPx.toFixed(1)} ${ry.toFixed(1)} 0 0 1 ${(oProj.sx + radPx).toFixed(1)} ${oProj.sy.toFixed(1)}" fill="none" stroke="${sColor}" stroke-width="1.5" stroke-dasharray="6 5" opacity="0.75" />`;
    }
    if (mesh.curved === 'sphere_cut' && projected.H) {
      const cutR = 0.99 * scale;
      const cutRy = Math.max(6, Math.abs(Math.sin(elRad)) * cutR);
      curvedSvg += `<ellipse cx="${projected.H.sx.toFixed(1)}" cy="${projected.H.sy.toFixed(1)}" rx="${cutR.toFixed(1)}" ry="${cutRy.toFixed(1)}" fill="${aColor}" fill-opacity="0.22" stroke="${aColor}" stroke-width="1.8" />`;
    }
  }

  // Optional Oxyz overlay axes
  let extraAxesSvg = '';
  if (state.showAxes && state.solidType !== 'oxyz_axes') {
    const o = projectPoint(rotatePoint({ x: 0, y: 0, z: 0 }, azRad, elRad), cx, cy, scale);
    const axX = projectPoint(rotatePoint({ x: 1.5, y: 0, z: 0 }, azRad, elRad), cx, cy, scale);
    const axY = projectPoint(rotatePoint({ x: 0, y: 0, z: 1.5 }, azRad, elRad), cx, cy, scale);
    const axZ = projectPoint(rotatePoint({ x: 0, y: 1.5, z: 0 }, azRad, elRad), cx, cy, scale);
    extraAxesSvg = `
      <line x1="${o.sx.toFixed(1)}" y1="${o.sy.toFixed(1)}" x2="${axX.sx.toFixed(1)}" y2="${axX.sy.toFixed(1)}" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#mf-3d-arrow)" />
      <line x1="${o.sx.toFixed(1)}" y1="${o.sy.toFixed(1)}" x2="${axY.sx.toFixed(1)}" y2="${axY.sy.toFixed(1)}" stroke="#16a34a" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#mf-3d-arrow)" />
      <line x1="${o.sx.toFixed(1)}" y1="${o.sy.toFixed(1)}" x2="${axZ.sx.toFixed(1)}" y2="${axZ.sy.toFixed(1)}" stroke="#2563eb" stroke-width="1.4" stroke-dasharray="4 3" marker-end="url(#mf-3d-arrow)" />
      <text x="${(axX.sx + 8).toFixed(1)}" y="${(axX.sy + 4).toFixed(1)}" font-family="Cambria, serif" font-size="13" font-style="italic" fill="#dc2626">x</text>
      <text x="${(axY.sx + 8).toFixed(1)}" y="${(axY.sy + 4).toFixed(1)}" font-family="Cambria, serif" font-size="13" font-style="italic" fill="#16a34a">y</text>
      <text x="${(axZ.sx + 8).toFixed(1)}" y="${(axZ.sy - 4).toFixed(1)}" font-family="Cambria, serif" font-size="13" font-style="italic" fill="#2563eb">z</text>`;
  }

  const edgesSvg = mesh.edges
    .map((e, idx) => {
      const p1 = projected[e.a];
      const p2 = projected[e.b];
      if (!p1 || !p2) return '';
      const isHidden = edgeHidden[idx];
      if (isHidden && !state.showHiddenEdges) return '';
      const color = e.accent ? state.accentColor || '#2563eb' : state.strokeColor || '#0f172a';
      const dash = isHidden ? ' stroke-dasharray="6 5" opacity="0.78"' : '';
      const sw = isHidden ? 1.6 : e.accent ? 2.4 : 2.1;
      const marker = e.arrow ? ' marker-end="url(#mf-3d-arrow)"' : '';
      return `<line x1="${p1.sx.toFixed(1)}" y1="${p1.sy.toFixed(1)}" x2="${p2.sx.toFixed(1)}" y2="${p2.sy.toFixed(1)}" stroke="${escapeXml(color)}" stroke-width="${sw}"${dash}${marker} stroke-linecap="round" />`;
    })
    .join('\n  ');

  const marksSvg = renderCustomMarksSvg(state.customMarks || [], projected, state.accentColor || '#2563eb');

  const validLabelKeys = mesh.labelKeys.filter((k) => projected[k]);
  const centroid = validLabelKeys.reduce(
    (acc, k) => ({
      sx: acc.sx + projected[k].sx / Math.max(1, validLabelKeys.length),
      sy: acc.sy + projected[k].sy / Math.max(1, validLabelKeys.length),
    }),
    { sx: 0, sy: 0 }
  );

  const labelsSvg = state.showLabels
    ? validLabelKeys
        .map((k) => {
          const p = projected[k];
          const dx = p.sx - centroid.sx;
          const dy = p.sy - centroid.sy;
          const len = Math.hypot(dx, dy) || 1;
          const lx = p.sx + (dx / len) * 16;
          const ly = p.sy + (dy / len) * 16;
          const text = state.customLabels?.[k]?.trim() || k;
          return `<circle cx="${p.sx.toFixed(1)}" cy="${p.sy.toFixed(1)}" r="2.7" fill="${sColor}" />
  <text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-family="Cambria, 'Times New Roman', serif" font-size="15" font-weight="700" font-style="italic" fill="${sColor}" text-anchor="middle" dominant-baseline="central">${escapeXml(text)}</text>`;
        })
        .join('\n  ')
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <marker id="mf-3d-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto">
      <path d="M 0 1.2 L 9.5 5 L 0 8.8 z" fill="context-stroke" />
    </marker>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />
  ${facesSvg}
  ${curvedSvg}
  ${extraAxesSvg}
  ${edgesSvg}
  ${marksSvg}
  ${labelsSvg}
</svg>`;
}

/**
 * Generates clean, compile-ready TikZ code matching the exact 3D projection,
 * visible/dashed edges, custom constructions, cross-section polygon, and labels.
 */
export function exportGeometry3DToTikz(state: Geometry3DState): string {
  const { mesh } = resolveMeshWithConstructions(state);
  const azRad = (state.azimuthDeg * Math.PI) / 180;
  const elRad = (state.elevationDeg * Math.PI) / 180;
  const scale = 2.1 * (state.zoom || 1);

  const projected: Record<string, { sx: number; sy: number }> = {};
  const tikzCoords: Record<string, { x: number; y: number }> = {};

  for (const [k, v] of Object.entries(mesh.vertices)) {
    const r = rotatePoint(v, azRad, elRad);
    const p = projectPoint(r, 0, 0, scale);
    projected[k] = p;
    tikzCoords[k] = { x: Number(p.sx.toFixed(2)), y: Number((-p.sy).toFixed(2)) };
  }

  const { edgeHidden } = computeHiddenEdgeFlags(mesh, projected);
  const lines: string[] = [
    `% ${mesh.title} — Xuất tự động từ MathFix EDU Studio`,
    `\\begin{tikzpicture}[line cap=round, line join=round, >=stealth, scale=1]`,
  ];

  const safeId = (k: string) => k.replace(/'/g, 'p').replace(/[^a-zA-Z0-9]/g, '_');

  for (const [k, c] of Object.entries(tikzCoords)) {
    lines.push(`  \\coordinate (${safeId(k)}) at (${c.x}, ${c.y});`);
  }

  // Accent faces (cross-sections / planes)
  for (const f of mesh.faces) {
    if (f.accent && f.vertices.length >= 3) {
      const path = f.vertices.map((vk) => `(${safeId(vk)})`).join(' -- ');
      lines.push(`  \\fill[blue!18, opacity=0.65] ${path} -- cycle;`);
    }
  }

  // Edges (solid vs dashed)
  mesh.edges.forEach((e, idx) => {
    const isHidden = edgeHidden[idx];
    if (isHidden && !state.showHiddenEdges) return;
    const opts: string[] = [];
    if (isHidden) opts.push('dashed');
    else opts.push('thick');
    if (e.accent) opts.push('blue');
    if (e.arrow) opts.push('->');
    lines.push(`  \\draw[${opts.join(', ')}] (${safeId(e.a)}) -- (${safeId(e.b)});`);
  });

  // Labels
  if (state.showLabels) {
    for (const k of mesh.labelKeys) {
      if (!tikzCoords[k]) continue;
      const lbl = state.customLabels?.[k]?.trim() || k;
      const pos = tikzCoords[k].y >= 0 ? 'above' : 'below';
      lines.push(`  \\fill (${safeId(k)}) circle (1.5pt) node[${pos}] {$${lbl}$};`);
    }
  }

  lines.push('\\end{tikzpicture}');
  return lines.join('\n');
}
