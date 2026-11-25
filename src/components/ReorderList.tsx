import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Reorder, useDragControls } from 'motion/react';

interface ReorderRowProps<T> {
  id: string;
  item: T;
  index: number;
  totalCount: number;
  onDragStateChange: (draggingId: string | null) => void;
  onDragCommit: () => void;
  isDraggingThis: boolean;
  renderItem: (
    item: T,
    index: number,
    totalCount: number,
    startDrag: (e: React.PointerEvent) => void,
    isDragging: boolean
  ) => React.ReactNode;
}

function ReorderRow<T>({
  id,
  item,
  index,
  totalCount,
  onDragStateChange,
  onDragCommit,
  isDraggingThis,
  renderItem,
}: ReorderRowProps<T>) {
  const dragControls = useDragControls();

  const startDrag = (e: React.PointerEvent) => {
    e.stopPropagation();
    dragControls.start(e);
  };

  return (
    <Reorder.Item
      as="div"
      value={id}
      dragListener={false}
      dragControls={dragControls}
      transition={{ type: 'spring', stiffness: 480, damping: 32, mass: 0.8 }}
      whileDrag={{
        scale: 1.02,
        boxShadow: '0 18px 40px rgba(0, 0, 0, 0.14)',
        zIndex: 40,
      }}
      onDragStart={() => onDragStateChange(id)}
      onDragEnd={() => {
        onDragStateChange(null);
        onDragCommit();
      }}
      className={`relative rounded-2xl ${isDraggingThis ? 'z-30' : ''}`}
      style={{ listStyle: 'none' }}
    >
      {renderItem(item, index, totalCount, startDrag, isDraggingThis)}
    </Reorder.Item>
  );
}

interface ReorderListProps<T> {
  items: T[];
  getId: (item: T) => string;
  onReorderIds: (orderedIds: string[]) => void;
  className?: string;
  renderItem: (
    item: T,
    index: number,
    totalCount: number,
    startDrag: (e: React.PointerEvent) => void,
    isDragging: boolean
  ) => React.ReactNode;
}

export function ReorderList<T>({
  items,
  getId,
  onReorderIds,
  className = 'space-y-2.5',
  renderItem,
}: ReorderListProps<T>) {
  const itemIds = useMemo(() => items.map(getId), [items, getId]);
  const [localIds, setLocalIds] = useState<string[]>(itemIds);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const isDraggingRef = useRef(false);
  const latestIdsRef = useRef<string[]>(itemIds);

  useEffect(() => {
    if (!isDraggingRef.current) {
      setLocalIds(itemIds);
      latestIdsRef.current = itemIds;
    }
  }, [itemIds]);

  const itemMap = useMemo(() => {
    const map = new Map<string, T>();
    for (const item of items) {
      map.set(getId(item), item);
    }
    return map;
  }, [items, getId]);

  const handleReorder = (nextIds: string[]) => {
    setLocalIds(nextIds);
    latestIdsRef.current = nextIds;
  };

  const handleDragStateChange = (id: string | null) => {
    isDraggingRef.current = id !== null;
    setDraggingId(id);
  };

  const handleDragCommit = () => {
    const committed = latestIdsRef.current;
    const changed =
      committed.length === itemIds.length &&
      committed.some((id, idx) => id !== itemIds[idx]);
    if (changed) {
      onReorderIds(committed);
    }
  };

  return (
    <Reorder.Group
      as="div"
      axis="y"
      values={localIds}
      onReorder={handleReorder}
      className={className}
    >
      {localIds.map((id, index) => {
        const item = itemMap.get(id);
        if (!item) return null;
        return (
          <ReorderRow
            key={id}
            id={id}
            item={item}
            index={index}
            totalCount={localIds.length}
            isDraggingThis={draggingId === id}
            onDragStateChange={handleDragStateChange}
            onDragCommit={handleDragCommit}
            renderItem={renderItem}
          />
        );
      })}
    </Reorder.Group>
  );
}
