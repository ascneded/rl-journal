// 1.51: move a training (or a whole section) into or out of a section.
import { CornerDownRight, Folder } from 'lucide-react';
import { useStore } from '../store';
import { activityById, activityTargets, moveActivityTo, moveSectionTo, sectionById, sectionDepth, sectionLabel, sectionTargets } from '../lib/journal';
import { Modal } from './ui';

export interface MoveItem {
  what: 'activity' | 'section';
  id: string;
}

export function MoveToSectionModal({ item, onClose }: { item: MoveItem; onClose: () => void }) {
  const data = useStore((s) => s.data);
  const mutate = useStore((s) => s.mutate);
  const toast = useStore((s) => s.toast);
  const isSection = item.what === 'section';
  const name = (isSection ? sectionById(data, item.id) : activityById(data, item.id))?.name ?? '';
  const inSection = isSection ? sectionById(data, item.id)?.parentId : activityById(data, item.id)?.sectionId;
  const targets = isSection ? sectionTargets(data, item.id) : activityTargets(data, item.id);

  const move = (sectionId: string) => {
    let ok = false;
    mutate((d) => void (ok = isSection ? moveSectionTo(d, item.id, sectionId) : moveActivityTo(d, item.id, sectionId)));
    onClose();
    if (ok) toast({ kind: 'success', title: `${name} is in ${sectionLabel(useStore.getState().data, sectionId)} now`, body: 'What you logged for it moved along.' });
  };

  return (
    <Modal
      title={`Move ${name}`}
      subtitle={`${inSection ? `Now in ${sectionLabel(data, inSection)}. ` : ''}Everything logged for it moves along, on every day.`}
      onClose={onClose}
    >
      {targets.length === 0 ? (
        <div className="muted small">There’s no other section it can go to. Add one first, with the folder button of a section or New section at the top.</div>
      ) : (
        <div className="stack" style={{ gap: 6 }}>
          {targets.map(({ section, taken }) => {
            const depth = sectionDepth(data, section.id);
            return (
              <button
                key={section.id}
                className="btn move-target"
                style={{ marginLeft: depth * 20 }}
                disabled={taken}
                title={taken ? `${section.name} already has a ${name}. Rename one of them first.` : `Move ${name} to ${sectionLabel(data, section.id)}`}
                onClick={() => move(section.id)}
              >
                {depth ? <CornerDownRight size={14} className="muted" /> : null}
                <Folder size={15} color={section.color} />
                <span className="ellipsis">{section.name}</span>
                {taken && <span className="muted tiny" style={{ marginLeft: 'auto' }}>has a {name} already</span>}
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
