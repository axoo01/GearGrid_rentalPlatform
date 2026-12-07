using System.Collections.Concurrent;
using GearGrid.Services.Auth;
using Microsoft.Extensions.Logging;

namespace GearGrid.Api.Tests.Infrastructure;

/// <summary>Captures the security audit trail so tests can check what was logged.</summary>
public sealed class SecurityLogCapture : ILoggerProvider
{
    private readonly ConcurrentQueue<SecurityLogEntry> _entries = new();

    public IReadOnlyList<SecurityLogEntry> Entries => _entries.ToArray();

    public ILogger CreateLogger(string categoryName) =>
        categoryName == SecurityEvents.Category ? new CapturingLogger(_entries) : Microsoft.Extensions.Logging.Abstractions.NullLogger.Instance;

    public void Dispose()
    {
    }

    private sealed class CapturingLogger(ConcurrentQueue<SecurityLogEntry> entries) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => true;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter) =>
            entries.Enqueue(new SecurityLogEntry(eventId.Id, logLevel, formatter(state, exception)));
    }
}

public sealed record SecurityLogEntry(int EventId, LogLevel Level, string Message);
