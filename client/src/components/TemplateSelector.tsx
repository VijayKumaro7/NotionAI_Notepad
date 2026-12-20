import { useCallback, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import {
  noteTemplates,
  NoteTemplate,
  extractPlaceholders,
  suggestPlaceholderValue,
  applyTemplateValues,
  mergeDraftedValues,
  type TemplateIconName,
} from "@shared/templates";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { createInFlight } from "@/lib/inFlight";
import { toast } from "sonner";
import {
  Search,
  ArrowRight,
  X,
  Sparkles,
  Square,
  ChartNoAxesGantt,
  ClipboardList,
  NotebookPen,
  FlaskConical,
  FileText,
  type LucideIcon,
} from "lucide-react";

const TEMPLATE_ICONS: Record<TemplateIconName, LucideIcon> = {
  project: ChartNoAxesGantt,
  meeting: ClipboardList,
  journal: NotebookPen,
  research: FlaskConical,
  blank: FileText,
};

function TemplateIcon({
  name,
  className,
}: {
  name: TemplateIconName;
  className: string;
}) {
  const Icon = TEMPLATE_ICONS[name];
  return <Icon className={className} aria-hidden="true" data-template-icon />;
}

interface TemplateSelectorProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (template: NoteTemplate, customName?: string) => void;
}

export function TemplateSelector({
  isOpen,
  onClose,
  onSelectTemplate,
}: TemplateSelectorProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<
    "all" | "work" | "personal" | "academic"
  >("all");
  const [previewTemplate, setPreviewTemplate] = useState<NoteTemplate | null>(
    null
  );
  const [customName, setCustomName] = useState("");
  const [placeholderValues, setPlaceholderValues] = useState<
    Record<string, string>
  >({});
  const [brief, setBrief] = useState("");

  // Drafting runs against a protected procedure, so it is only offered to
  // someone signed in. Signed-out visitors on the landing page still get the
  // template and the blanks — they just fill them in themselves.
  const { isAuthenticated } = useAuth();

  // Which blanks the person has actually typed in. Needed because the state
  // also holds auto-suggested dates, and a draft should be allowed to replace
  // one of those but never something typed by hand. A ref rather than state:
  // the mutation's onSuccess closes over its render, and a Set in state would
  // be the one from before the edit.
  const editedByHand = useRef<Set<string>>(new Set());

  // Which template placeholderValues was seeded for — not read off
  // previewTemplate, because leaving the preview (the header X or the
  // footer "Back" button) clears previewTemplate but must not make
  // handleSelectTemplate forget whose values these are. Without this as
  // its own ref, Back then "Use Template" on that very same card would
  // throw away everything just typed, the guard below having nothing left
  // to compare against.
  const placeholderValuesTemplateId = useRef<string | null>(null);

  // The vanilla client rather than the mutation hook: the hook builds its own
  // call with nowhere to put an AbortSignal, and this is a paid model call that
  // outlives the dialog it was started from. Same reason as the chat box.
  const utils = trpc.useUtils();
  const inFlight = useMemo(createInFlight, []);
  const [drafting, setDrafting] = useState(false);

  const draftBlanks = useCallback(async () => {
    if (!previewTemplate) return;

    const attempt = inFlight.start();
    setDrafting(true);

    try {
      const { values: drafted } =
        await utils.client.templates.draftBlanks.mutate(
          { templateId: previewTemplate.id, brief: brief.trim() },
          { signal: attempt.signal }
        );

      // Only the draft still being waited on may fill the blanks. A reply
      // arriving after Stop, or after another template was opened, would
      // otherwise write one template's answers into another's fields.
      if (!inFlight.owns(attempt)) return;

      setPlaceholderValues(current => {
        const { values } = mergeDraftedValues(
          current,
          drafted,
          editedByHand.current
        );
        return values;
      });

      const applied = Object.keys(drafted).filter(
        token => !editedByHand.current.has(token)
      );

      if (applied.length === 0) {
        toast.info(
          Object.keys(drafted).length > 0
            ? "Everything it drafted was already filled in."
            : "Nothing to fill in from that — try naming the project, dates or people."
        );
        return;
      }

      toast.success(
        `Drafted ${applied.length} ${applied.length === 1 ? "blank" : "blanks"}`
      );
    } catch (error) {
      // A stop has already said so; there is nothing to add for a draft the
      // dialog has moved on from either.
      if (attempt.signal.aborted) return;
      if (inFlight.owns(attempt)) {
        toast.error(
          error instanceof Error ? error.message : "Could not draft the blanks"
        );
      }
    } finally {
      if (inFlight.settle(attempt)) setDrafting(false);
    }
  }, [previewTemplate, brief, utils, inFlight]);

  /**
   * Stop a draft in flight.
   *
   * Letting go as well as aborting: the reply may already be on its way, and a
   * draft the dialog still holds is one it would write into the blanks when it
   * lands. The server passes the same abort to the model, so the call being
   * paid for stops too.
   */
  const stopDrafting = useCallback(() => {
    if (!inFlight.abandon()) return;
    setDrafting(false);
    toast("Stopped. The blanks are as you left them.");
  }, [inFlight]);

  const placeholders = useMemo(
    () => (previewTemplate ? extractPlaceholders(previewTemplate.content) : []),
    [previewTemplate]
  );

  // Content as it will actually be created, so the preview shows the real thing.
  const resolvedContent = useMemo(
    () =>
      previewTemplate
        ? applyTemplateValues(previewTemplate.content, placeholderValues)
        : "",
    [previewTemplate, placeholderValues]
  );

  const openPreview = (template: NoteTemplate) => {
    setPreviewTemplate(template);
    placeholderValuesTemplateId.current = template.id;
    // Pre-fill the ones worth guessing at; the rest start blank.
    const suggested: Record<string, string> = {};
    for (const placeholder of extractPlaceholders(template.content)) {
      const value = suggestPlaceholderValue(placeholder);
      if (value) suggested[placeholder] = value;
    }
    setPlaceholderValues(suggested);
    // A different template means different blanks — carrying the brief, the
    // "typed by hand" marks or a name typed for the last template across
    // would apply them to a note that never asked for them.
    setBrief("");
    setCustomName("");
    editedByHand.current = new Set();
    // A draft still running belongs to the template being left behind, and its
    // answers would land in blanks that never asked for them.
    inFlight.abandon();
    setDrafting(false);
  };

  const categories = [
    { id: "all", label: "All Templates" },
    { id: "work", label: "Work" },
    { id: "personal", label: "Personal" },
    { id: "academic", label: "Academic" },
  ];

  const filteredTemplates = noteTemplates.filter(template => {
    const matchesSearch =
      template.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      template.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory =
      selectedCategory === "all" || template.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  /**
   * Leaving the dialog, by any door.
   *
   * A draft still running belongs to a dialog nobody is looking at: the model
   * call is paid for either way, so it is stopped rather than left to finish
   * into a component that has gone.
   */
  /**
   * Back out of a template's preview to the list.
   *
   * Same reason as switching template: the draft in flight is answering for a
   * template nobody is looking at any more.
   */
  const closePreview = useCallback(() => {
    inFlight.abandon();
    setDrafting(false);
    setPreviewTemplate(null);
  }, [inFlight]);

  const close = useCallback(() => {
    inFlight.abandon();
    setDrafting(false);
    onClose();
  }, [inFlight, onClose]);

  const handleSelectTemplate = (template: NoteTemplate) => {
    // placeholderValues belongs to whichever template was last previewed, not
    // necessarily this one — the grid's own "Use Template" button calls this
    // directly, skipping openPreview (and the reset it does) entirely. Apply
    // it only when it is actually this template's values; otherwise this
    // template has never had a blank filled in and gets none. Checked
    // against the ref, not previewTemplate?.id: leaving the preview (either
    // "Back" button) nulls previewTemplate but must not make this forget
    // whose values placeholderValues still holds.
    const values =
      template.id === placeholderValuesTemplateId.current
        ? placeholderValues
        : {};

    // Substitute here so everything downstream just sees finished content.
    onSelectTemplate(
      {
        ...template,
        content: applyTemplateValues(template.content, values),
      },
      customName
    );
    setCustomName("");
    setPlaceholderValues({});
    placeholderValuesTemplateId.current = null;
    setPreviewTemplate(null);
    close();
  };

  return (
    <Dialog open={isOpen} onOpenChange={close}>
      {/* sm: prefix required — DialogContent's own sm:max-w-lg would otherwise
          win and squeeze the three-column grid into 512px. */}
      <DialogContent className="sm:max-w-4xl h-[min(48rem,90vh)] content-start overflow-y-auto overscroll-contain [scrollbar-gutter:stable]">
        <DialogHeader>
          <DialogTitle className="text-2xl">Choose a Template</DialogTitle>
          <DialogDescription>
            Select a template to get started or create a blank note
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6">
          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Search templates…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="input-premium pl-10"
            />
          </div>

          {/* Category Filter */}
          <div className="flex gap-2 flex-wrap">
            {categories.map(category => (
              <button
                key={category.id}
                onClick={() => setSelectedCategory(category.id as any)}
                aria-pressed={selectedCategory === category.id}
                className={`px-4 py-2 rounded-lg font-medium transition-colors duration-200 ${
                  selectedCategory === category.id
                    ? "bg-primary text-primary-foreground hover:opacity-90"
                    : "bg-card border border-border hover:bg-muted hover:border-foreground/40"
                }`}
              >
                {category.label}
              </button>
            ))}
          </div>

          {/* Templates Grid */}
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredTemplates.map(template => (
              <div
                key={template.id}
                className="card-premium cursor-pointer group hover:border-primary/50 transition-colors duration-300 flex flex-col"
                onClick={() => openPreview(template)}
              >
                <TemplateIcon
                  name={template.icon}
                  className="w-8 h-8 mb-3 text-accent"
                />
                <h3 className="text-lg font-semibold mb-2">{template.name}</h3>
                <p className="text-sm text-muted-foreground mb-4 flex-1">
                  {template.description}
                </p>
                <Button
                  onClick={e => {
                    e.stopPropagation();
                    handleSelectTemplate(template);
                  }}
                  className="btn-premium w-full text-sm gap-2"
                >
                  Use Template
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

          {filteredTemplates.length === 0 && (
            <div className="text-center py-12">
              <p className="text-muted-foreground">
                No templates found matching your search.
              </p>
            </div>
          )}
        </div>

        {/* Preview Modal */}
        {previewTemplate && (
          <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-card rounded-sm border border-border max-w-2xl w-full max-h-[80vh] overflow-y-auto overscroll-contain">
              <div className="sticky top-0 bg-card border-b border-border p-6 flex items-center justify-between">
                <div>
                  <h2 className="text-2xl font-bold flex items-center gap-3">
                    <TemplateIcon
                      name={previewTemplate.icon}
                      className="w-7 h-7 text-accent"
                    />
                    {previewTemplate.name}
                  </h2>
                  <p className="text-muted-foreground mt-1">
                    {previewTemplate.description}
                  </p>
                </div>
                <button
                  onClick={closePreview}
                  aria-label="Back to templates"
                  className="p-2 hover:bg-muted rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {/* Custom Name Input */}
                <div className="space-y-2">
                  <label className="text-sm font-semibold">
                    Note Name (Optional)
                  </label>
                  <Input
                    placeholder={`e.g., ${previewTemplate.name} - Q1 2026`}
                    value={customName}
                    onChange={e => setCustomName(e.target.value)}
                    className="input-premium"
                  />
                </div>

                {/* Draft the blanks with AI */}
                {isAuthenticated && placeholders.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-4">
                    <label
                      htmlFor="template-brief"
                      className="text-sm font-semibold flex items-center gap-2"
                    >
                      <Sparkles className="w-4 h-4 text-primary" />
                      Draft with AI
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Say a little about this note. Anything your brief does not
                      cover is left blank rather than invented.
                    </p>
                    <Textarea
                      id="template-brief"
                      rows={3}
                      value={brief}
                      onChange={e => setBrief(e.target.value)}
                      placeholder={`e.g. ${
                        previewTemplate.id === "meeting-notes"
                          ? "Weekly design sync on Tuesday at 10am, with Priya and Sam, about the new onboarding flow."
                          : "Migrating billing to Stripe, I am the project manager, we start on Monday."
                      }`}
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        onClick={() => void draftBlanks()}
                        disabled={!brief.trim() || drafting}
                        className="btn-premium gap-2"
                      >
                        {drafting ? (
                          <>
                            <Spinner className="w-4 h-4" />
                            Drafting…
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            Draft the blanks
                          </>
                        )}
                      </Button>
                      {drafting && (
                        <Button
                          variant="outline"
                          onClick={stopDrafting}
                          className="gap-2"
                          aria-label="Stop drafting"
                        >
                          <Square className="w-3 h-3" />
                          Stop
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Fill in the blanks */}
                {placeholders.length > 0 && (
                  <div className="space-y-2">
                    <label className="text-sm font-semibold">
                      Fill in the blanks{" "}
                      <span className="font-normal text-muted-foreground">
                        — anything left blank stays in the note
                      </span>
                    </label>
                    <div className="grid sm:grid-cols-2 gap-3 max-h-52 overflow-y-auto overscroll-contain pr-1">
                      {placeholders.map(placeholder => (
                        <div key={placeholder} className="space-y-1">
                          <label
                            htmlFor={`placeholder-${placeholder}`}
                            className="text-xs text-muted-foreground"
                          >
                            {placeholder}
                          </label>
                          <Input
                            id={`placeholder-${placeholder}`}
                            value={placeholderValues[placeholder] ?? ""}
                            placeholder={placeholder}
                            onChange={e => {
                              editedByHand.current.add(placeholder);
                              setPlaceholderValues(current => ({
                                ...current,
                                [placeholder]: e.target.value,
                              }));
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Preview */}
                <div className="space-y-2">
                  <label className="text-sm font-semibold">Preview</label>
                  {/* The whole note, not the first 500 characters. The box
                      already scrolls, and the truncation meant the sections
                      people fill in last — the team, the metrics, the notes —
                      were never visible in the preview of their own edits. */}
                  <div className="bg-background rounded-lg p-4 border border-border max-h-64 overflow-y-auto overscroll-contain">
                    <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono">
                      {resolvedContent}
                    </pre>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex gap-3 pt-4">
                  {/* btn-premium-outline never sets a background, so on a
                      Button it just inherited the filled variant — two
                      identical primary buttons side by side. */}
                  <Button
                    variant="outline"
                    onClick={closePreview}
                    className="flex-1"
                  >
                    Back
                  </Button>
                  <Button
                    onClick={() => handleSelectTemplate(previewTemplate)}
                    className="btn-premium flex-1 gap-2"
                  >
                    Create Note
                    <ArrowRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
