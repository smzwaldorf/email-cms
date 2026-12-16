import { useState, type ReactNode } from 'react'
import {
  AutoScrollActivator,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type Modifier,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, List, ListCollapse } from 'lucide-react'
import type { AdminArticle } from '@/types/admin'

interface SortableArticleTableProps {
  articles: AdminArticle[]
  disabled: boolean
  onDragStart: () => void
  onMove: (from: number, to: number) => void
  children: (article: AdminArticle) => ReactNode
}

const stayInTable: Modifier = ({ transform, draggingNodeRect: row, containerNodeRect: body }) => ({
  ...transform,
  x: 0,
  y:
    row && body ? Math.max(body.top - row.top, Math.min(transform.y, body.bottom - row.bottom)) : transform.y,
})

// A row with expanded class settings can be much taller than its neighbours.
// Compare the actual insertion positions after the intervening rows shift.
const nearestPosition: CollisionDetection = ({ active, collisionRect, droppableRects }) => {
  const origin = droppableRects.get(active.id)
  if (!origin) return []

  let closest = active.id
  let distance = Math.abs(collisionRect.top - origin.top)
  for (const [id, rect] of droppableRects) {
    const targetTop = rect.top < origin.top ? rect.top : rect.bottom - origin.height
    const delta = Math.abs(collisionRect.top - targetTop)
    if (delta < distance) {
      closest = id
      distance = delta
    }
  }
  return [{ id: closest }]
}

const screenReaderInstructions = {
  draggable: '按空白鍵或 Enter 拿起文章，用上下方向鍵移動，再按空白鍵或 Enter 放下，按 Esc 取消。',
}

export function SortableArticleTable({
  articles,
  disabled,
  onDragStart,
  onMove,
  children,
}: SortableArticleTableProps) {
  const [compact, setCompact] = useState(false)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const ids = articles.map((article) => article.id)
  const announcements: Announcements = {
    onDragStart: ({ active }) => `已拿起「${active.data.current?.title}」，共 ${ids.length} 篇。`,
    onDragOver: ({ over }) => (over ? `移至第 ${ids.indexOf(String(over.id)) + 1} 篇。` : undefined),
    onDragEnd: ({ over }) => (over ? `已放在第 ${ids.indexOf(String(over.id)) + 1} 篇。` : '已取消排序。'),
    onDragCancel: () => '已取消排序。',
  }

  return (
    <DndContext
      accessibility={{ announcements, screenReaderInstructions }}
      sensors={sensors}
      collisionDetection={nearestPosition}
      autoScroll={{
        activator: AutoScrollActivator.DraggableRect,
        threshold: { x: 0.01, y: 0.04 },
        acceleration: 4,
        interval: 10,
      }}
      modifiers={[stayInTable]}
      onDragStart={onDragStart}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id)
          onMove(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
      }}
    >
      {articles.length > 1 && (
        <div className="flex items-center justify-between gap-3 px-4 py-2 lg:px-6">
          <p className="text-xs text-waldorf-clay-600">拖曳左側把手調整順序，放開即儲存。</p>
          <button
            type="button"
            onClick={() => setCompact(!compact)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-waldorf-cream-300 px-3 py-2 text-sm font-medium text-waldorf-clay-700 hover:bg-waldorf-cream-100"
          >
            {compact ? <ListCollapse size={16} /> : <List size={16} />}
            {compact ? '完整檢視' : '精簡排序'}
          </button>
        </div>
      )}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <table className="block w-full text-left text-sm lg:table" aria-label="文章編排">
          <thead className="hidden bg-waldorf-cream-50 text-xs tracking-wider text-waldorf-clay-500 lg:table-header-group">
            <tr>
              <th className="w-32 py-3 pl-6">順序</th>
              <th className="px-4 py-3">標題</th>
              <th className="w-28 px-4 py-3">狀態</th>
              {!compact && (
                <>
                  <th className="w-60 px-4 py-3">班級投遞</th>
                  <th className="w-52 px-4 py-3">最後更新</th>
                  <th className="w-32 py-3 pr-6 text-right">操作</th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="block divide-y divide-waldorf-cream-200 bg-white lg:table-row-group">
            {articles.map((article) => (
              <SortableArticleRow
                key={article.id}
                article={article}
                disabled={disabled || articles.length === 1}
                onMove={onMove}
              >
                {!compact && children(article)}
              </SortableArticleRow>
            ))}
          </tbody>
        </table>
      </SortableContext>
    </DndContext>
  )
}

interface SortableArticleRowProps {
  article: AdminArticle
  disabled: boolean
  onMove: SortableArticleTableProps['onMove']
  children: ReactNode
}

function SortableArticleRow({ article, disabled, onMove, children }: SortableArticleRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
    isSorting,
    index,
    newIndex,
    items,
  } = useSortable({
    id: article.id,
    data: { title: article.title },
    attributes: { roleDescription: '排序把手' },
    disabled,
  })
  const position = (
    <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-waldorf-cream-100 px-1 text-xs font-semibold tabular-nums text-waldorf-clay-700">
      {newIndex + 1}
    </span>
  )
  const arrowClass =
    'h-6 w-8 rounded text-base leading-none text-waldorf-peach-700 hover:bg-waldorf-peach-50 disabled:opacity-30'
  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-1 motion-reduce:!transition-none lg:table-row ${
        isDragging
          ? 'z-10 bg-waldorf-sage-100 shadow-lg ring-2 ring-inset ring-waldorf-sage-400'
          : 'hover:bg-waldorf-cream-50'
      }`}
    >
      <td className="py-0.5 lg:pl-4">
        <div className="flex items-center gap-1">
          {items.length === 1 ? (
            position
          ) : (
            <>
              <button
                ref={setActivatorNodeRef}
                type="button"
                {...attributes}
                {...listeners}
                aria-label={`拖曳排序：${article.title}，第 ${index + 1} 篇`}
                title="拖曳排序，或按空白鍵後用上下方向鍵移動"
                className="inline-flex h-11 touch-none select-none items-center gap-1 rounded-lg px-1.5 text-waldorf-clay-600 aria-disabled:cursor-default aria-disabled:opacity-60 cursor-grab hover:bg-waldorf-sage-100 focus-visible:ring-2 focus-visible:ring-waldorf-sage-500 active:cursor-grabbing"
              >
                <GripVertical size={18} aria-hidden />
                {position}
              </button>
              <div role="group" aria-label={article.title} className="flex flex-col">
                <button
                  type="button"
                  aria-label="上移"
                  className={arrowClass}
                  disabled={disabled || isSorting || index === 0}
                  onClick={() => onMove(index, index - 1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label="下移"
                  className={arrowClass}
                  disabled={disabled || isSorting || index === items.length - 1}
                  onClick={() => onMove(index, index + 1)}
                >
                  ↓
                </button>
              </div>
            </>
          )}
        </div>
      </td>
      <td className="font-medium text-waldorf-clay-800 lg:px-4 [overflow-wrap:anywhere]">{article.title}</td>
      <td className="lg:px-4">
        <span
          className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            article.status === 'published'
              ? 'bg-waldorf-sage-100 text-waldorf-sage-700'
              : 'bg-waldorf-peach-100 text-waldorf-peach-700'
          }`}
        >
          {article.status === 'published' ? '已發布' : '草稿'}
        </span>
      </td>
      {children}
    </tr>
  )
}
