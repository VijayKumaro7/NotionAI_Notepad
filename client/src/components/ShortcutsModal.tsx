import { useState } from "react";
import { Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  SHORTCUTS,
  groupShortcutsByCategory,
  formatKeys,
  ShortcutCategory,
} from "@/lib/shortcuts";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function ShortcutsModal({
  isOpen,
  onClose,
}: ShortcutsModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<
    ShortcutCategory | "All"
  >("All");

  const grouped = groupShortcutsByCategory();
  const helpShortcut = SHORTCUTS.find(s => s.id === "help");
  const categories: (ShortcutCategory | "All")[] = [
    "All",
    "Navigation",
    "Editing",
    "Formatting",
    "General",
    "Search",
  ];

  const filteredShortcuts = SHORTCUTS.filter(shortcut => {
    const matchesSearch =
      shortcut.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      shortcut.description.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesCategory =
      selectedCategory === "All" || shortcut.category === selectedCategory;

    return matchesSearch && matchesCategory;
  });

  return (
    // Radix rather than a hand-rolled overlay: a help sheet opened from the
    // keyboard that Escape would not close is the worst place to leave that
    // gap. It also had no role, and left focus on whatever was behind it.
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-3xl h-[min(40rem,80vh)] flex flex-col p-0 gap-0 [@media(max-height:500px)]:overflow-y-auto">
        {/* Header */}
        <DialogHeader className="p-6 border-b border-border text-left shrink-0">
          <DialogTitle className="text-2xl font-bold text-foreground">
            Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Master these shortcuts to work faster
          </DialogDescription>
        </DialogHeader>

        {/* Search */}
        <div className="px-6 pt-4 pb-2 shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-3 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search shortcuts…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Category Tabs */}
        <div className="px-6 pt-2 pb-4 flex flex-wrap gap-2 shrink-0">
          {categories.map(category => (
            <button
              key={category}
              onClick={() => setSelectedCategory(category)}
              className={`px-4 py-2 rounded-lg font-medium text-sm transition-colors whitespace-nowrap ${
                selectedCategory === category
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted"
              }`}
            >
              {category}
            </button>
          ))}
        </div>

        {/* Shortcuts List */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-6 pb-6 [@media(max-height:500px)]:flex-none [@media(max-height:500px)]:overflow-visible">
          {filteredShortcuts.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-muted-foreground">
              <p>No shortcuts found</p>
            </div>
          ) : (
            <div className="space-y-4">
              {selectedCategory === "All"
                ? categories
                    .filter(cat => cat !== "All")
                    .map(category => {
                      const categoryShortcuts = grouped[
                        category as ShortcutCategory
                      ].filter(s => filteredShortcuts.includes(s));
                      if (categoryShortcuts.length === 0) return null;

                      return (
                        <div key={category}>
                          <h3 className="text-sm font-semibold text-foreground mb-3 uppercase tracking-wide">
                            {category}
                          </h3>
                          <div className="space-y-2">
                            {categoryShortcuts.map(shortcut => (
                              <div
                                key={shortcut.id}
                                className="flex items-center justify-between p-3 rounded-lg hover:bg-muted transition-colors"
                              >
                                <div className="flex-1">
                                  <p className="font-medium text-foreground">
                                    {shortcut.name}
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    {shortcut.description}
                                  </p>
                                </div>
                                <div className="ml-4 px-3 py-1 bg-muted rounded-lg font-mono text-sm font-semibold text-muted-foreground whitespace-nowrap">
                                  {formatKeys(shortcut.keys)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })
                : filteredShortcuts.map(shortcut => (
                    <div
                      key={shortcut.id}
                      className="flex items-center justify-between p-3 rounded-lg hover:bg-muted transition-colors"
                    >
                      <div className="flex-1">
                        <p className="font-medium text-foreground">
                          {shortcut.name}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {shortcut.description}
                        </p>
                      </div>
                      <div className="ml-4 px-3 py-1 bg-muted rounded-lg font-mono text-sm font-semibold text-muted-foreground whitespace-nowrap">
                        {formatKeys(shortcut.keys)}
                      </div>
                    </div>
                  ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="hidden sm:block px-6 py-4 border-t border-border bg-muted rounded-b-xl shrink-0">
          <p className="text-xs text-muted-foreground">
            Tip: Press{" "}
            <kbd className="px-2 py-1 bg-muted rounded font-mono text-xs">
              {helpShortcut ? formatKeys(helpShortcut.keys) : "Cmd+?"}
            </kbd>{" "}
            anytime to open this help
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
