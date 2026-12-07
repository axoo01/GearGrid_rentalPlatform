using System.Threading.Channels;
using GearGrid.Data;
using GearGrid.Models;

namespace GearGrid.Services.Auth;

/// <summary>
/// Events waiting to be saved to the SecurityAuditLogs table. Bounded, so a flood of events can't use up memory;
/// when it is full, new entries are dropped from the table (they are still in the normal log).
/// </summary>
public sealed class SecurityAuditQueue
{
    public const int Capacity = 10_000;

    private readonly Channel<SecurityAuditLog> _channel = Channel.CreateBounded<SecurityAuditLog>(
        new BoundedChannelOptions(Capacity) { FullMode = BoundedChannelFullMode.DropWrite, SingleReader = true });

    public ChannelReader<SecurityAuditLog> Reader => _channel.Reader;

    public void Enqueue(SecurityAuditLog entry) => _channel.Writer.TryWrite(entry);
}

/// <summary>
/// Copies every "GearGrid.Security" log entry into <see cref="SecurityAuditQueue"/>, taking the user id and IP from
/// the event's structured values. Logging never waits for the database.
/// </summary>
public sealed class SecurityAuditLoggerProvider : ILoggerProvider
{
    private readonly SecurityAuditQueue _queue;
    private readonly TimeProvider _time;

    public SecurityAuditLoggerProvider(SecurityAuditQueue queue, TimeProvider time)
    {
        _queue = queue;
        _time = time;
    }

    public ILogger CreateLogger(string categoryName) =>
        categoryName == SecurityEvents.Category
            ? new AuditLogger(_queue, _time)
            : Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance;

    public void Dispose()
    {
    }

    private sealed class AuditLogger(SecurityAuditQueue queue, TimeProvider time) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel != LogLevel.None;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            var values = state as IReadOnlyList<KeyValuePair<string, object?>> ?? [];
            var message = formatter(state, exception);
            queue.Enqueue(new SecurityAuditLog
            {
                OccurredAtUtc = time.GetUtcNow().UtcDateTime,
                EventId = eventId.Id,
                EventName = EventName(eventId),
                Level = logLevel.ToString(),
                UserId = int.TryParse(Value(values, "UserId"), out var userId) ? userId : null,
                IpAddress = Value(values, "Ip") is { Length: > 0 and <= 45 } ip ? ip : null,
                Message = message.Length > SecurityAuditLog.MessageMaxLength ? message[..SecurityAuditLog.MessageMaxLength] : message
            });
        }

        /// <summary>"LogWrongPassword" (the logging method's name) becomes "WrongPassword".</summary>
        private static string EventName(EventId eventId)
        {
            var name = eventId.Name ?? eventId.Id.ToString();
            name = name.StartsWith("Log", StringComparison.Ordinal) && name.Length > 3 ? name[3..] : name;
            return name.Length > 64 ? name[..64] : name;
        }

        private static string? Value(IReadOnlyList<KeyValuePair<string, object?>> values, string key) =>
            values.FirstOrDefault(pair => pair.Key == key).Value?.ToString();
    }
}

/// <summary>Saves queued security events to the database in small batches, in the background.</summary>
public sealed class SecurityAuditWriter : BackgroundService
{
    private const int BatchSize = 100;

    private readonly SecurityAuditQueue _queue;
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<SecurityAuditWriter> _logger;

    public SecurityAuditWriter(SecurityAuditQueue queue, IServiceScopeFactory scopes, ILogger<SecurityAuditWriter> logger)
    {
        _queue = queue;
        _scopes = scopes;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try
        {
            while (await _queue.Reader.WaitToReadAsync(stoppingToken))
            {
                await SaveBatchAsync(CancellationToken.None);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Shutting down: save what is already queued.
            while (_queue.Reader.TryPeek(out _))
            {
                await SaveBatchAsync(CancellationToken.None);
            }
        }
    }

    private async Task SaveBatchAsync(CancellationToken cancellationToken)
    {
        var batch = new List<SecurityAuditLog>(BatchSize);
        while (batch.Count < BatchSize && _queue.Reader.TryRead(out var entry))
        {
            batch.Add(entry);
        }

        if (batch.Count == 0)
        {
            return;
        }

        try
        {
            await using var scope = _scopes.CreateAsyncScope();
            var context = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            context.SecurityAuditLogs.AddRange(batch);
            await context.SaveChangesAsync(cancellationToken);
        }
        catch (Exception exception)
        {
            // Logged under this class's own category, not "GearGrid.Security", so a failure can't loop back here.
            _logger.LogError(exception, "Could not save {Count} security audit entries to the database.", batch.Count);
        }
    }
}
