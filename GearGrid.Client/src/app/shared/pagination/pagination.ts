import { Component, computed, input, output } from '@angular/core';

type PageItem = { kind: 'page'; page: number } | { kind: 'gap'; key: string };

/** Page navigation for a PagedResult: Previous / numbered pages with gaps / Next, plus a range summary. */
@Component({
  selector: 'app-pagination',
  template: `
    @if (totalCount() > 0) {
      <nav class="pagination" aria-label="Pagination">
        <p class="pagination__summary">Showing {{ rangeStart() }}–{{ rangeEnd() }} of {{ totalCount() }}</p>
        @if (totalPages() > 1) {
          <div class="pagination__controls">
            <button type="button" class="btn" [disabled]="page() <= 1" (click)="go(page() - 1)">Previous</button>
            @for (item of items(); track item.kind === 'page' ? item.page : item.key) {
              @if (item.kind === 'page') {
                <button
                  type="button"
                  class="btn btn--icon"
                  [class.btn--primary]="item.page === page()"
                  [attr.aria-current]="item.page === page() ? 'page' : null"
                  [attr.aria-label]="'Page ' + item.page"
                  (click)="go(item.page)"
                >{{ item.page }}</button>
              } @else {
                <span class="pagination__gap" aria-hidden="true">…</span>
              }
            }
            <button type="button" class="btn" [disabled]="page() >= totalPages()" (click)="go(page() + 1)">Next</button>
          </div>
        }
      </nav>
    }
  `,
  styles: `
    .pagination { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); }
    .pagination__summary { color: var(--text-secondary); font-size: var(--fs-sm); }
    .pagination__controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); }
    .pagination__gap { padding-inline: var(--space-1); color: var(--text-tertiary); }
    .btn[disabled] { cursor: not-allowed; opacity: 0.45; }
  `,
})
export class Pagination {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly totalCount = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly pageChange = output<number>();

  protected readonly rangeStart = computed(() =>
    Math.min(this.totalCount(), (this.page() - 1) * this.pageSize() + 1),
  );
  protected readonly rangeEnd = computed(() => Math.min(this.totalCount(), this.page() * this.pageSize()));

  /** First, last, current ±1, with gaps. */
  protected readonly items = computed<PageItem[]>(() => {
    const total = this.totalPages();
    const current = this.page();
    const pages = [...new Set([1, total, current - 1, current, current + 1])]
      .filter((page) => page >= 1 && page <= total)
      .sort((a, b) => a - b);

    const result: PageItem[] = [];
    pages.forEach((page, index) => {
      if (index > 0 && page - pages[index - 1] > 1) {
        result.push({ kind: 'gap', key: `gap-${page}` });
      }
      result.push({ kind: 'page', page });
    });
    return result;
  });

  protected go(page: number): void {
    if (page >= 1 && page <= this.totalPages() && page !== this.page()) {
      this.pageChange.emit(page);
    }
  }
}
