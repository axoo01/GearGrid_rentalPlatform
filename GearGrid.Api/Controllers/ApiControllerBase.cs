using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;

namespace GearGrid.Controllers;

/// <summary>
/// Common base for API controllers. Every error response is an RFC 7807 ProblemDetails body:
/// read <c>detail</c> for the message and, on 400 validation failures, <c>errors</c> for field messages.
/// </summary>
[ApiController]
[ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status500InternalServerError)]
public abstract class ApiControllerBase : ControllerBase
{
    protected ObjectResult BadRequestProblem(string detail) =>
        Problem(detail: detail, statusCode: StatusCodes.Status400BadRequest);

    protected ObjectResult NotFoundProblem(string detail) =>
        Problem(detail: detail, statusCode: StatusCodes.Status404NotFound);

    protected ObjectResult ConflictProblem(string detail) =>
        Problem(detail: detail, statusCode: StatusCodes.Status409Conflict);

    protected ObjectResult UnauthorizedProblem(string detail) =>
        Problem(detail: detail, statusCode: StatusCodes.Status401Unauthorized);

    /// <summary>A 400 ValidationProblemDetails tied to one field, so forms can show it inline.</summary>
    protected ActionResult FieldProblem(string field, string message)
    {
        // A fresh dictionary keeps the key exactly as given (camelCase); the request's ModelState may
        // already hold a PascalCase entry for the same field from form binding.
        var errors = new ModelStateDictionary();
        errors.AddModelError(field, message);
        return ValidationProblem(errors);
    }

    protected int CurrentUserId()
    {
        var claim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(claim, out var userId))
        {
            throw new InvalidOperationException("The authenticated token has no valid user identifier.");
        }

        return userId;
    }

    /// <summary>
    /// Matches an optional filter value case-insensitively against allowed values and returns the
    /// canonical spelling. Returns false when the value is present but not allowed.
    /// </summary>
    protected static bool TryNormalizeFilter(string? value, IEnumerable<string> allowed, out string? normalized)
    {
        normalized = null;
        if (string.IsNullOrWhiteSpace(value))
        {
            return true;
        }

        normalized = allowed.FirstOrDefault(option => string.Equals(option, value.Trim(), StringComparison.OrdinalIgnoreCase));
        return normalized is not null;
    }
}
