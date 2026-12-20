export interface PosterCell {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export interface StoryGridSpec {
  columns: number;
  rows: number;
  cells: PosterCell[];
  titleFontSize: number;
  compact: boolean;
}

export type StoryLayoutMode = 'auto' | 'cards' | 'clean_grid';

export function computeStoryGridLayout(params: {
  count: number;
  canvasWidth: number;
  canvasHeight: number;
  topSafeArea: number;
  bottomSafeArea: number;
  horizontalPadding: number;
  layoutMode: StoryLayoutMode;
}): StoryGridSpec {
  const count = Math.max(0, params.count);
  if (count === 0) {
    return { columns: 1, rows: 1, cells: [], titleFontSize: 24, compact: false };
  }

  let columns = 1;
  if (count === 1) columns = 1;
  else if (count <= 3) columns = count === 2 ? 2 : 3;
  else if (count <= 4) columns = 2;
  else if (count <= 6) columns = 3;
  else if (count <= 9) columns = 3;
  else if (count <= 12) columns = 4;
  else if (count <= 16) columns = 4;
  else columns = 5;

  if (params.layoutMode === 'cards' && count <= 4) {
    columns = count === 1 ? 1 : 2;
  } else if (params.layoutMode === 'clean_grid' && count >= 4 && count <= 6) {
    columns = 3;
  }

  const rows = Math.ceil(count / columns);
  const availWidth = params.canvasWidth - params.horizontalPadding * 2;
  const availHeight = params.canvasHeight - params.topSafeArea - params.bottomSafeArea;

  const gapX = columns >= 4 ? 18 : 26;
  const gapY = rows >= 4 ? 18 : 26;

  const maxCellWidth = (availWidth - gapX * (columns - 1)) / columns;
  const maxCellHeight = (availHeight - gapY * (rows - 1)) / rows;

  // Preserve classic anime poster portrait ratio (~0.70 width / height)
  const targetRatio = 0.70;
  let cellWidth = maxCellWidth;
  let cellHeight = cellWidth / targetRatio;

  if (cellHeight > maxCellHeight) {
    cellHeight = maxCellHeight;
    cellWidth = cellHeight * targetRatio;
  }

  // Cap single poster so it remains refined and balanced
  if (count === 1) {
    cellWidth = Math.min(cellWidth, 560);
    cellHeight = cellWidth / targetRatio;
  } else if (count === 2) {
    cellWidth = Math.min(cellWidth, 430);
    cellHeight = cellWidth / targetRatio;
  }

  const totalGridHeight = rows * cellHeight + (rows - 1) * gapY;
  const startY = params.topSafeArea + Math.max(0, (availHeight - totalGridHeight) / 2);

  const cells: PosterCell[] = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / columns);
    const colInRow = i % columns;
    const itemsInThisRow = row === rows - 1 ? count - row * columns : columns;
    const rowWidth = itemsInThisRow * cellWidth + (itemsInThisRow - 1) * gapX;
    const rowStartX = (params.canvasWidth - rowWidth) / 2;

    // RTL visual order inside row: start from right edge going left
    const visualCol = itemsInThisRow - 1 - colInRow;
    const x = rowStartX + visualCol * (cellWidth + gapX);
    const y = startY + row * (cellHeight + gapY);

    cells.push({
      index: i,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(cellWidth),
      height: Math.round(cellHeight),
      radius: columns >= 4 ? 14 : 20,
    });
  }

  const titleFontSize =
    columns === 1 ? 30 : columns === 2 ? 23 : columns === 3 ? 19 : columns === 4 ? 15 : 13;

  return {
    columns,
    rows,
    cells,
    titleFontSize,
    compact: count > 9,
  };
}
