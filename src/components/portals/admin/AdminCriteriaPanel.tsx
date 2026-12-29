import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../../../lib/api.ts';
import type {
  AcademicConfigState,
  EvaluationConfig,
  EvaluationCriterion,
} from '../../../shared/types.ts';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  inputClass,
  selectClass,
} from '../../ui/Primitives.tsx';

export const AdminCriteriaPanel: React.FC<{
  criteria: EvaluationCriterion[];
  subjectCriteria?: Record<string, EvaluationCriterion[]>;
  academicConfig?: AcademicConfigState;
  evaluationConfig: EvaluationConfig;
  submittedCount: number;
  onUpdated: (
    criteria: EvaluationCriterion[],
    config?: EvaluationConfig,
    subjectCriteria?: Record<string, EvaluationCriterion[]>,
  ) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}> = ({
  criteria,
  subjectCriteria = {},
  academicConfig,
  evaluationConfig,
  submittedCount,
  onUpdated,
  onToast,
}) => {
  const [roundName, setRoundName] = useState(evaluationConfig.roundName);
  const [allowDecimals, setAllowDecimals] = useState(evaluationConfig.allowDecimals);
  const [isPublished, setIsPublished] = useState(evaluationConfig.published);
  const [savingConfig, setSavingConfig] = useState(false);

  // Scope: 'GLOBAL' or academic subject code (e.g. 'DBMS', 'ML')
  const [selectedScope, setSelectedScope] = useState<string>('GLOBAL');

  // Criterion modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<EvaluationCriterion | null>(null);
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cMax, setCMax] = useState('10');
  const [cWeight, setCWeight] = useState('');
  const [cActive, setCActive] = useState(true);
  const [cError, setCError] = useState<string | null>(null);
  const [savingCrit, setSavingCrit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<EvaluationCriterion | null>(null);
  const [deletingCrit, setDeletingCrit] = useState(false);
  const [reordering, setReordering] = useState(false);

  useEffect(() => {
    setRoundName(evaluationConfig.roundName);
    setAllowDecimals(evaluationConfig.allowDecimals);
    setIsPublished(evaluationConfig.published);
  }, [evaluationConfig]);

  const scopeCriteria = useMemo(() => {
    if (selectedScope === 'GLOBAL') return criteria;
    return subjectCriteria[selectedScope] ?? [];
  }, [selectedScope, criteria, subjectCriteria]);

  const sortedCriteria = useMemo(
    () => [...scopeCriteria].sort((a, b) => a.sortOrder - b.sortOrder),
    [scopeCriteria],
  );

  const totalActiveMaxMarks = useMemo(
    () =>
      sortedCriteria
        .filter((c) => c.isActive !== false)
        .reduce((s, c) => s + c.maxMarks, 0),
    [sortedCriteria],
  );

  const totalActiveWeightage = useMemo(
    () =>
      sortedCriteria
        .filter((c) => c.isActive !== false && typeof c.weightage === 'number')
        .reduce((s, c) => s + (c.weightage ?? 0), 0),
    [sortedCriteria],
  );

  const activeSubjectList = useMemo(
    () => (academicConfig?.subjects ?? []).filter((s) => s.isActive),
    [academicConfig],
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingConfig) return;
    if (roundName.trim().length < 2) {
      onToast('error', 'Round name must be at least 2 characters.');
      return;
    }
    setSavingConfig(true);
    try {
      const res = await apiFetch<{ evaluationConfig: EvaluationConfig }>(
        '/api/admin/evaluation-config',
        {
          method: 'PATCH',
          body: JSON.stringify({
            roundName: roundName.trim(),
            allowDecimalScores: allowDecimals,
            isPublished,
          }),
        },
      );
      onUpdated(criteria, res.evaluationConfig);
      onToast('success', 'Evaluation rubric configuration updated.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const openAdd = () => {
    setEditTarget(null);
    setCName('');
    setCDesc('');
    setCMax('10');
    setCWeight('');
    setCActive(true);
    setCError(null);
    setModalOpen(true);
  };

  const openEdit = (c: EvaluationCriterion) => {
    setEditTarget(c);
    setCName(c.name);
    setCDesc(c.description);
    setCMax(String(c.maxMarks));
    setCWeight(c.weightage !== undefined ? String(c.weightage) : '');
    setCActive(c.isActive !== false);
    setCError(null);
    setModalOpen(true);
  };

  const handleSaveCriterion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCrit) return;
    const cleanName = cName.trim();
    const maxNum = Number(cMax);
    const weightNum = cWeight.trim() ? Number(cWeight.trim()) : undefined;
    if (cleanName.length < 2) {
      setCError('Criterion name must be at least 2 characters.');
      return;
    }
    if (!Number.isFinite(maxNum) || maxNum < 1 || maxNum > 500) {
      setCError('Maximum marks must be between 1 and 500.');
      return;
    }
    if (weightNum !== undefined && (!Number.isFinite(weightNum) || weightNum <= 0 || weightNum > 100)) {
      setCError('Weightage must be greater than 0 and at most 100%.');
      return;
    }
    setSavingCrit(true);
    setCError(null);
    const scopeCode = selectedScope === 'GLOBAL' ? undefined : selectedScope;
    try {
      if (editTarget) {
        const res = await apiFetch<{
          criteria: EvaluationCriterion[];
          subjectCriteria?: Record<string, EvaluationCriterion[]>;
          evaluationConfig: EvaluationConfig;
        }>(`/api/admin/criteria/${editTarget.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: cleanName,
            description: cDesc.trim(),
            maxMarks: Math.round(maxNum * 100) / 100,
            ...(weightNum !== undefined ? { weightage: Math.round(weightNum * 100) / 100 } : {}),
            ...(scopeCode ? { subjectCode: scopeCode } : {}),
            isActive: cActive,
          }),
        });
        onUpdated(res.criteria, res.evaluationConfig, res.subjectCriteria);
        onToast('success', `Updated criterion "${cleanName}".`);
      } else {
        const res = await apiFetch<{
          criteria: EvaluationCriterion[];
          subjectCriteria?: Record<string, EvaluationCriterion[]>;
          evaluationConfig: EvaluationConfig;
        }>('/api/admin/criteria', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            description: cDesc.trim(),
            maxMarks: Math.round(maxNum * 100) / 100,
            ...(weightNum !== undefined ? { weightage: Math.round(weightNum * 100) / 100 } : {}),
            ...(scopeCode ? { subjectCode: scopeCode } : {}),
            isActive: cActive,
          }),
        });
        onUpdated(res.criteria, res.evaluationConfig, res.subjectCriteria);
        onToast('success', `Added evaluation criterion "${cleanName}".`);
      }
      setModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save criterion.';
      setCError(msg);
      onToast('error', msg);
    } finally {
      setSavingCrit(false);
    }
  };

  const handleToggleCriterion = async (c: EvaluationCriterion) => {
    const scopeCode = selectedScope === 'GLOBAL' ? undefined : selectedScope;
    try {
      const res = await apiFetch<{
        criteria: EvaluationCriterion[];
        subjectCriteria?: Record<string, EvaluationCriterion[]>;
        evaluationConfig: EvaluationConfig;
      }>(`/api/admin/criteria/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: c.name,
          description: c.description,
          maxMarks: c.maxMarks,
          ...(c.weightage !== undefined ? { weightage: c.weightage } : {}),
          ...(scopeCode ? { subjectCode: scopeCode } : {}),
          isActive: c.isActive === false,
        }),
      });
      onUpdated(res.criteria, res.evaluationConfig, res.subjectCriteria);
      onToast(
        'success',
        c.isActive === false ? `Enabled "${c.name}".` : `Disabled "${c.name}".`,
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not toggle criterion.');
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const nextIdx = index + direction;
    if (nextIdx < 0 || nextIdx >= sortedCriteria.length || reordering) return;
    const reordered = [...sortedCriteria];
    const [item] = reordered.splice(index, 1);
    reordered.splice(nextIdx, 0, item);
    setReordering(true);
    const scopeCode = selectedScope === 'GLOBAL' ? undefined : selectedScope;
    try {
      const res = await apiFetch<{
        criteria: EvaluationCriterion[];
        subjectCriteria?: Record<string, EvaluationCriterion[]>;
      }>('/api/admin/criteria/reorder', {
        method: 'POST',
        body: JSON.stringify({
          orderedIds: reordered.map((c) => c.id),
          ...(scopeCode ? { subjectCode: scopeCode } : {}),
        }),
      });
      onUpdated(res.criteria, undefined, res.subjectCriteria);
      onToast('success', 'Updated criterion display order.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to reorder criteria.');
    } finally {
      setReordering(false);
    }
  };

  const handleDeleteCriterion = async () => {
    if (!deleteTarget || deletingCrit) return;
    setDeletingCrit(true);
    try {
      const res = await apiFetch<{
        criteria: EvaluationCriterion[];
        subjectCriteria?: Record<string, EvaluationCriterion[]>;
        evaluationConfig: EvaluationConfig;
      }>(`/api/admin/criteria/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      onUpdated(res.criteria, res.evaluationConfig, res.subjectCriteria);
      onToast('success', `Deleted criterion "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Could not delete criterion.');
    } finally {
      setDeletingCrit(false);
    }
  };

  return (
    <div className="space-y-5">
      {submittedCount > 0 && (
        <Alert variant="info">
          <strong className="block font-semibold mb-0.5">
            Criteria Versioning Active (v{evaluationConfig.version})
          </strong>
          {submittedCount} official evaluation{submittedCount === 1 ? ' has' : 's have'} already been submitted.
          Editing or adding criteria automatically advances the rubric version while keeping historical score snapshots untouched.
        </Alert>
      )}

      {/* Round Configuration Form */}
      <Card padding="md">
        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="type-heading-sm inline-flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 theme-accent-text" aria-hidden="true" />
                Evaluation Round Settings
              </h3>
              <p className="type-body-sm">
                Configure round title, scoring precision, and visibility for all judges.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={isPublished ? 'success' : 'warning'}>
                {isPublished ? 'Published' : 'Unpublished'}
              </Badge>
              <Badge variant="accent" className="font-mono">
                Total Active Max: {totalActiveMaxMarks} pts
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <Field label="Evaluation Round Name">
              <input
                type="text"
                value={roundName}
                onChange={(e) => setRoundName(e.target.value)}
                className={inputClass}
                placeholder="Main Project Evaluation"
              />
            </Field>

            <label className="min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-input)] theme-canvas-subtle border border-[var(--border-default)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={allowDecimals}
                onChange={(e) => setAllowDecimals(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span className="text-[var(--text-primary)]">Allow decimal scores (e.g. 8.5)</span>
            </label>

            <label className="min-h-[50px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-[var(--radius-input)] theme-canvas-subtle border border-[var(--border-default)] cursor-pointer text-sm">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span className="text-[var(--text-primary)]">Publish criteria to Judge Portal</span>
            </label>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" variant="primary" loading={savingConfig}>
              Save Round Settings
            </Button>
          </div>
        </form>
      </Card>

      {/* Criteria List */}
      <Card padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="type-heading-sm">
                Scoring Rubric ({sortedCriteria.filter((c) => c.isActive !== false).length} Active)
              </h3>
              <Badge variant={selectedScope === 'GLOBAL' ? 'neutral' : 'accent'}>
                {selectedScope === 'GLOBAL'
                  ? 'Global Default Rubric'
                  : `Subject Override: ${selectedScope}`}
              </Badge>
              {totalActiveWeightage > 0 && (
                <Badge variant="info" className="font-mono">
                  Weighted: {totalActiveWeightage}%
                </Badge>
              )}
            </div>
            <p className="type-body-sm">
              {selectedScope === 'GLOBAL'
                ? 'Applied automatically to subjects that do not define custom subject criteria.'
                : `Custom criteria for ${selectedScope}. Leave empty to inherit the Global Default Rubric.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeSubjectList.length > 0 && (
              <select
                aria-label="Select rubric scope"
                value={selectedScope}
                onChange={(e) => setSelectedScope(e.target.value)}
                className={`${selectClass} sm:w-auto`}
              >
                <option value="GLOBAL">
                  Global Default Rubric ({criteria.filter((c) => c.isActive !== false).length})
                </option>
                {activeSubjectList.map((s) => {
                  const customCount = (subjectCriteria[s.code] ?? []).filter(
                    (c) => c.isActive !== false,
                  ).length;
                  return (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                      {customCount > 0 ? ` (${customCount} custom)` : ' (Inherits Global)'}
                    </option>
                  );
                })}
              </select>
            )}
            <Button size="sm" variant="primary" onClick={openAdd}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Criterion
            </Button>
          </div>
        </div>

        {sortedCriteria.length === 0 ? (
          <EmptyState
            title={
              selectedScope === 'GLOBAL'
                ? 'No Evaluation Criteria Configured'
                : `No Custom Criteria for ${selectedScope}`
            }
            description={
              selectedScope === 'GLOBAL'
                ? 'Add at least one evaluation criterion so judges can score assigned projects.'
                : `${selectedScope} currently inherits the Global Default Rubric. Add a criterion below only if ${selectedScope} requires specialized scoring.`
            }
            actionLabel={
              selectedScope === 'GLOBAL'
                ? 'Add First Criterion'
                : `Add ${selectedScope} Criterion`
            }
            onAction={openAdd}
          />
        ) : (
          <div className="space-y-2.5">
            {sortedCriteria.map((c, idx) => {
              const active = c.isActive !== false;
              return (
                <div
                  key={c.id}
                  className={`p-4 rounded-[var(--radius-sm)] theme-canvas-subtle border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    active ? 'border-[var(--border-default)]' : 'border-dashed border-[var(--border-subtle)] opacity-75'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[var(--text-muted)]">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-[var(--text-heading)]">{c.name}</span>
                      <Badge variant="accent" className="font-mono">
                        Max {c.maxMarks}
                      </Badge>
                      {typeof c.weightage === 'number' && c.weightage > 0 && (
                        <Badge variant="info" className="font-mono">
                          Weight {c.weightage}%
                        </Badge>
                      )}
                      <Badge variant={active ? 'success' : 'neutral'}>
                        {active ? 'Active' : 'Disabled'}
                      </Badge>
                    </div>
                    {c.description && (
                      <p className="text-xs text-[var(--text-secondary)] mt-1">
                        {c.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === 0 || reordering}
                      aria-label={`Move ${c.name} up`}
                      onClick={() => void handleMove(idx, -1)}
                    >
                      <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={idx === sortedCriteria.length - 1 || reordering}
                      aria-label={`Move ${c.name} down`}
                      onClick={() => void handleMove(idx, 1)}
                    >
                      <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => openEdit(c)}>
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void handleToggleCriterion(c)}
                    >
                      {active ? (
                        <>
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          Disable
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Enable
                        </>
                      )}
                    </Button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(c)}
                      aria-label={`Delete criterion ${c.name}`}
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-[var(--radius-sm)] text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Add / Edit Criterion Modal */}
      <Modal
        open={modalOpen}
        onClose={() => !savingCrit && setModalOpen(false)}
        title={editTarget ? `Edit Criterion — ${editTarget.name}` : 'Add Evaluation Criterion'}
        subtitle="Define criterion name, maximum marks, and scoring rubric description."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveCriterion} className="space-y-4">
          {cError && <Alert variant="error">{cError}</Alert>}
          <Field label="Criterion Name">
            <input
              type="text"
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              className={inputClass}
              placeholder="Innovation & Problem Relevance"
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Maximum Marks">
              <input
                type="number"
                min={1}
                max={500}
                step="any"
                required
                value={cMax}
                onChange={(e) => setCMax(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                className={inputClass}
              />
            </Field>
            <Field label="Weightage %" hint="Optional weighted scoring">
              <input
                type="number"
                min={1}
                max={100}
                step="any"
                value={cWeight}
                onChange={(e) => setCWeight(e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
                placeholder="Equal if blank"
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Description" hint="Optional guidance shown to judges">
            <textarea
              rows={2}
              value={cDesc}
              onChange={(e) => setCDesc(e.target.value)}
              className={inputClass}
              placeholder="Originality, novelty, and societal or technical impact..."
            />
          </Field>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={cActive}
              onChange={(e) => setCActive(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span className="text-[var(--text-primary)]">Active criterion</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={savingCrit}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingCrit}>
              {editTarget ? 'Save Changes' : 'Add Criterion'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deletingCrit && setDeleteTarget(null)}
        onConfirm={handleDeleteCriterion}
        busy={deletingCrit}
        title={`Delete Criterion "${deleteTarget?.name ?? ''}"?`}
        description="Criteria already referenced by submitted evaluations cannot be deleted; disable them instead."
        confirmLabel="Delete Criterion"
      />
    </div>
  );
};
