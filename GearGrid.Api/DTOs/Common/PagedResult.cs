using Microsoft.EntityFrameworkCore;

namespace GearGrid.DTOs.Common;

/// <summary>Shared envelope for every paginated list endpoint.</summary>
public sealed class PagedResult<T>
{
    public IReadOnlyList<T> Items { get; init; } = Array.Empty<T>();
    public int Page { get; init; }
    public int PageSize { get; init; }
    public int TotalCount { get; init; }
    public int TotalPages { get; init; }

    public PagedResult<TOut> Select<TOut>(Func<T, TOut> map) => new()
    {
        Items = Items.Select(map).ToList(),
        Page = Page,
        PageSize = PageSize,
        TotalCount = TotalCount,
        TotalPages = TotalPages
    };
}

/// <summary>
/// Page parameters clamped to safe bounds: page &gt;= 1 and pageSize within 1..<see cref="Paging.MaxPageSize"/>.
/// Out-of-range input is clamped silently rather than rejected.
/// </summary>
public readonly record struct PageRequest
{
    public PageRequest(int page, int pageSize)
    {
        Page = Math.Max(1, page);
        PageSize = Math.Clamp(pageSize, 1, Paging.MaxPageSize);
    }

    public int Page { get; }
    public int PageSize { get; }
    public int Skip => (Page - 1) * PageSize;
}

public static class Paging
{
    public const int DefaultPageSize = 12;
    public const int MaxPageSize = 50;

    /// <summary>
    /// Counts and pages an ordered query. A page beyond the last page returns an empty <c>items</c> list.
    /// </summary>
    public static async Task<PagedResult<T>> ToPagedResultAsync<T>(
        this IQueryable<T> query,
        PageRequest paging,
        CancellationToken cancellationToken)
    {
        var totalCount = await query.CountAsync(cancellationToken);
        var totalPages = (int)Math.Ceiling(totalCount / (double)paging.PageSize);
        var items = paging.Page > totalPages
            ? new List<T>()
            : await query.Skip(paging.Skip).Take(paging.PageSize).ToListAsync(cancellationToken);

        return new PagedResult<T>
        {
            Items = items,
            Page = paging.Page,
            PageSize = paging.PageSize,
            TotalCount = totalCount,
            TotalPages = totalPages
        };
    }
}
