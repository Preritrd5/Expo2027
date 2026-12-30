import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Lock, Search, X } from 'lucide-react';
import {
  formatAcademicYearLabel,
  getActiveDepartments,
  getActiveSemestersForDepartmentYear,
  getActiveSubjectsForDepartmentSemester,
  getActiveYearsForDepartment,
  type AcademicConfigState,
} from '../../../shared/academicConfig.ts';
import {
  STANDARD_SECTIONS,
  EMPTY_ACADEMIC_FORM_VALUES,
  computeAutoClassName,
  applyDepartmentSelection,
  applyYearSelection,
  applySemesterSelection,
  applySubjectSelection,
  applySectionSelection,
  evaluateRoomChoicesForTeam,
  type AcademicFormValues,
  type EvaluatedRoomChoice,
} from '../../../shared/academicFormHelpers.ts';
import { Field, inputClass, readOnlyInputClass, selectClass } from '../../ui/Primitives.tsx';
import type { AdminRoom } from './adminUtils.ts';

export {
  STANDARD_SECTIONS,
  EMPTY_ACADEMIC_FORM_VALUES,
  computeAutoClassName,
  applyDepartmentSelection,
  applyYearSelection,
  applySemesterSelection,
  applySubjectSelection,
  applySectionSelection,
  evaluateRoomChoicesForTeam,
  type AcademicFormValues,
  type EvaluatedRoomChoice,
};

export const SearchableSectionSelect: React.FC<{
  value: string;
  onChange: (section: string) => void;
  extraSections?: string[];
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
}> = ({
  value,
  onChange,
  extraSections = [],
  required = true,
  disabled = false,
  placeholder = 'Select or type section (e.g. A)',
  ariaLabel = 'Section',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const options = useMemo(() => {
    const set = new Set<string>(STANDARD_SECTIONS);
    for (const s of extraSections) {
      const clean = s.trim().toUpperCase();
      if (clean) set.add(clean);
    }
    return Array.from(set);
  }, [extraSections]);

  const filteredOptions = useMemo(() => {
    const q = value.trim().toUpperCase();
    if (!q || options.includes(q)) return options;
    return options.filter((opt) => opt.includes(q));
  }, [options, value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      <div className="relative flex items-center">
        <input
          type="text"
          required={required}
          disabled={disabled}
          maxLength={20}
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={value}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
          className={`${inputClass} pr-10`}
        />
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Toggle section options"
          onClick={() => setOpen((prev) => !prev)}
          className="absolute right-2.5 p-1.5 rounded-[var(--radius-xs)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {open && !disabled && (
        <div
          role="listbox"
          aria-label="Available sections"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-[var(--radius-md)] bg-[#1B2A47] border border-[var(--border-strong)] shadow-xl max-h-52 overflow-y-auto p-1.5 space-y-0.5"
        >
          {filteredOptions.map((sec) => {
            const active = value.trim().toUpperCase() === sec;
            return (
              <button
                key={sec}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(sec);
                  setOpen(false);
                }}
                className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-[var(--radius-sm)] text-sm text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white font-semibold'
                    : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
                }`}
              >
                <span>Section {sec}</span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
          {value.trim() && !options.includes(value.trim().toUpperCase()) && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(value.trim().toUpperCase());
                setOpen(false);
              }}
              className="w-full px-3 py-2 rounded-[var(--radius-sm)] text-sm text-left text-[#FFD447] hover:bg-[var(--bg-interactive-hover)] cursor-pointer"
            >
              Use custom section &ldquo;{value.trim().toUpperCase()}&rdquo;
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const SearchableRoomSelect: React.FC<{
  value: string;
  onChange: (roomNo: string) => void;
  rooms: AdminRoom[];
  cohort: {
    department: string;
    semester: number;
    subjectCode: string;
    subject: string;
  };
  excludeTeamId?: string;
  disabled?: boolean;
}> = ({ value, onChange, rooms, cohort, excludeTeamId, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  const choices = useMemo(
    () => evaluateRoomChoicesForTeam(rooms, cohort, excludeTeamId),
    [rooms, cohort, excludeTeamId],
  );

  const selectedChoice = useMemo(
    () =>
      value.trim()
        ? choices.find((c) => c.room.roomNo.toUpperCase() === value.trim().toUpperCase()) ?? null
        : null,
    [choices, value],
  );

  const filteredChoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return choices;
    return choices.filter(
      (c) =>
        c.displayLabel.toLowerCase().includes(q) ||
        c.room.building.toLowerCase().includes(q) ||
        c.room.floor.toLowerCase().includes(q) ||
        (c.unavailableReason ?? '').toLowerCase().includes(q),
    );
  }, [choices, search]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const compatibleChoices = filteredChoices.filter((c) => c.compatible);
  const unavailableChoices = filteredChoices.filter((c) => !c.compatible);

  return (
    <div ref={rootRef} className="relative w-full min-w-0">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Assigned Room"
        onClick={() => {
          setSearch('');
          setOpen((prev) => !prev);
        }}
        className={`${selectClass} flex items-center justify-between gap-2 text-left cursor-pointer`}
      >
        <span
          className={`truncate ${
            selectedChoice || value.trim()
              ? 'text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          {selectedChoice
            ? selectedChoice.displayLabel
            : value.trim()
              ? `${value.trim().toUpperCase()} (Currently assigned)`
              : 'Unassigned — Allocate Later'}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value.trim() && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selected room"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-[var(--text-muted)] transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && !disabled && (
        <div
          role="listbox"
          aria-label="Available expo rooms"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-[var(--radius-md)] bg-[#1B2A47] border border-[var(--border-strong)] shadow-xl overflow-hidden"
        >
          <div className="p-2 border-b border-[var(--border-subtle)] bg-[#16233C]">
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search room, block, or cohort..."
                aria-label="Filter compatible rooms"
                className="w-full min-h-[44px] rounded-[var(--radius-sm)] bg-[var(--bg-input)] border border-[var(--border-default)] pl-9 pr-3 py-2 text-base sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--focus-outline)]"
              />
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto overscroll-contain p-1.5 space-y-1">
            <button
              type="button"
              role="option"
              aria-selected={!value.trim()}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-[var(--radius-sm)] text-sm text-left cursor-pointer ${
                !value.trim()
                  ? 'bg-[#2563EB] text-white font-semibold'
                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
              }`}
            >
              <span>Unassigned — Allocate Later</span>
              {!value.trim() && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
            </button>

            {compatibleChoices.length > 0 && (
              <div className="pt-1">
                <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#FFD447]">
                  Compatible Rooms ({compatibleChoices.length})
                </p>
                {compatibleChoices.map((c) => {
                  const selected = value.trim().toUpperCase() === c.room.roomNo.toUpperCase();
                  return (
                    <button
                      key={c.room.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(c.room.roomNo);
                        setOpen(false);
                      }}
                      className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-sm)] text-sm text-left cursor-pointer ${
                        selected
                          ? 'bg-[#2563EB] text-white font-semibold'
                          : 'text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
                      }`}
                    >
                      <span className="break-words sm:truncate font-mono text-[13px] sm:text-[13.5px]">{c.displayLabel}</span>
                      {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}

            {unavailableChoices.length > 0 && (
              <div className="pt-1">
                <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Incompatible / Unavailable ({unavailableChoices.length})
                </p>
                {unavailableChoices.map((c) => (
                  <button
                    key={c.room.id}
                    type="button"
                    role="option"
                    aria-disabled="true"
                    disabled
                    className="w-full min-h-[44px] flex flex-col px-3 py-2 rounded-[var(--radius-sm)] text-left opacity-50 cursor-not-allowed"
                  >
                    <span className="break-words sm:truncate font-mono text-[12.5px] sm:text-[13px] text-[var(--text-secondary)]">
                      {c.displayLabel}
                    </span>
                    {c.unavailableReason && (
                      <span className="text-[11.5px] text-[var(--text-muted)] break-words">
                        {c.unavailableReason}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {filteredChoices.length === 0 && (
              <p className="px-3 py-3 text-xs text-[var(--text-muted)] text-center">
                No rooms match &ldquo;{search}&rdquo;.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const AcademicSelectorFields: React.FC<{
  config: AcademicConfigState;
  value: AcademicFormValues;
  onChange: (next: AcademicFormValues) => void;
  clearRoomOnCohortChange?: boolean;
  extraSections?: string[];
}> = ({
  config,
  value,
  onChange,
  clearRoomOnCohortChange = true,
  extraSections = [],
}) => {
  const departments = useMemo(() => getActiveDepartments(config), [config]);
  const yearsForDept = useMemo(
    () => (value.department ? getActiveYearsForDepartment(config, value.department) : []),
    [config, value.department],
  );
  const semestersForDeptYear = useMemo(
    () =>
      value.department && value.academicYear > 0
        ? getActiveSemestersForDepartmentYear(config, value.department, value.academicYear)
        : [],
    [config, value.department, value.academicYear],
  );
  const subjectsForDeptSem = useMemo(
    () =>
      value.department && value.semester > 0
        ? getActiveSubjectsForDepartmentSemester(config, value.department, value.semester)
        : [],
    [config, value.department, value.semester],
  );

  const singleSemesterLocked =
    Boolean(value.department) &&
    value.academicYear > 0 &&
    semestersForDeptYear.length === 1;

  const opts = { clearRoom: clearRoomOnCohortChange };

  return (
    <>
      <Field label="Department" required>
        <select
          required
          aria-label="Department"
          value={value.department}
          onChange={(e) => onChange(applyDepartmentSelection(config, value, e.target.value, opts))}
          className={selectClass}
        >
          <option value="">Select department</option>
          {departments.map((d) => (
            <option key={d.code} value={d.code}>
              {d.code} — {d.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Academic Year" required>
        <select
          required
          disabled={!value.department}
          aria-label="Academic Year"
          value={value.academicYear > 0 ? String(value.academicYear) : ''}
          onChange={(e) =>
            onChange(applyYearSelection(config, value, Number(e.target.value || 0), opts))
          }
          className={selectClass}
        >
          <option value="">
            {value.department ? 'Select academic year' : 'Select department first'}
          </option>
          {yearsForDept.map((yr) => (
            <option key={yr} value={String(yr)}>
              {formatAcademicYearLabel(yr)}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Semester"
        required
        hint={singleSemesterLocked ? 'Auto-selected for year' : undefined}
      >
        {singleSemesterLocked ? (
          <div
            aria-label="Semester"
            aria-readonly="true"
            className={`${readOnlyInputClass} flex items-center justify-between gap-2`}
          >
            <span>Semester {value.semester}</span>
            <Lock className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
          </div>
        ) : (
          <select
            required
            disabled={!value.department || value.academicYear <= 0}
            aria-label="Semester"
            value={value.semester > 0 ? String(value.semester) : ''}
            onChange={(e) =>
              onChange(applySemesterSelection(config, value, Number(e.target.value || 0), opts))
            }
            className={selectClass}
          >
            <option value="">
              {value.academicYear > 0 ? 'Select semester' : 'Select academic year first'}
            </option>
            {semestersForDeptYear.map((sem) => (
              <option key={sem} value={String(sem)}>
                Semester {sem}
              </option>
            ))}
          </select>
        )}
      </Field>

      <Field label="Subject" required>
        <select
          required
          disabled={!value.department || value.semester <= 0 || subjectsForDeptSem.length === 0}
          aria-label="Subject"
          value={value.subjectCode}
          onChange={(e) => onChange(applySubjectSelection(config, value, e.target.value, opts))}
          className={selectClass}
        >
          <option value="">
            {!value.semester || value.semester <= 0
              ? 'Select semester first'
              : subjectsForDeptSem.length === 0
                ? 'No active subject configured'
                : 'Select subject'}
          </option>
          {subjectsForDeptSem.map((s) => (
            <option key={s.code} value={s.code}>
              {s.code} — {s.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Section" required>
        <SearchableSectionSelect
          value={value.section}
          onChange={(nextSec) => onChange(applySectionSelection(value, nextSec))}
          extraSections={extraSections}
          required
        />
      </Field>

      <Field label="Class" hint="Auto-generated">
        <input
          type="text"
          readOnly
          aria-readonly="true"
          aria-label="Class"
          value={value.className}
          placeholder="Auto-generated (e.g. 3rd Sem CSE-A)"
          className={readOnlyInputClass}
        />
      </Field>
    </>
  );
};
