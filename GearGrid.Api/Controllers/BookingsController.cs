using System.Security.Claims;
using System.Security.Cryptography;
using System.Text.Json;
using GearGrid.Data;
using GearGrid.DTOs.Bookings;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize(AuthenticationSchemes = JwtBearerDefaults.AuthenticationScheme, Roles = "Renter")]
public sealed class BookingsController : ControllerBase
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;
    private readonly ITimeLimitedDataProtector _snapshotProtector;

    public BookingsController(
        ApplicationDbContext context,
        BookingService booking,
        IDataProtectionProvider dataProtectionProvider)
    {
        _context = context;
        _booking = booking;
        _snapshotProtector = dataProtectionProvider
            .CreateProtector("GearGrid.BookingReview.v1")
            .ToTimeLimitedDataProtector();
    }

    [HttpPost("quote")]
    public async Task<ActionResult<QuoteResponse>> Quote(QuoteRequest request, CancellationToken cancellationToken)
    {
        var validationError = BookingService.ValidateRequest(
            request.StartDate, request.EndDate, request.Quantity, DateTime.Today);
        if (validationError is not null)
        {
            return BadRequest(new { message = validationError });
        }

        var equipment = await _booking.BookableEquipment()
            .Include(item => item.Company)
            .FirstOrDefaultAsync(item => item.EquipmentId == request.EquipmentId, cancellationToken);
        if (equipment is null)
        {
            return NotFound(new { message = "This equipment is not available to book." });
        }

        var availableQuantity = await _booking.GetUnitsAvailableAsync(equipment, request.StartDate, request.EndDate);
        if (request.Quantity > availableQuantity)
        {
            return Conflict(new
            {
                message = availableQuantity == 0
                    ? "No units are free for those dates. Try different dates."
                    : $"Only {availableQuantity} unit(s) are free for those dates."
            });
        }

        var userId = CurrentUserId();
        var renter = await _context.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(user => user.UserId == userId && user.Role == "Renter", cancellationToken);
        if (renter is null)
        {
            return Forbid();
        }

        var quote = BookingService.Quote(equipment, request.Quantity, request.StartDate, request.EndDate);
        var orderReference = await _booking.GenerateOrderReferenceAsync();
        var contractText = BookingService.BuildContractText(
            equipment,
            renter,
            request.Quantity,
            request.StartDate.Date,
            request.EndDate.Date,
            quote,
            orderReference);
        var snapshot = new BookingReviewSnapshot(
            equipment.EquipmentId,
            renter.UserId,
            request.Quantity,
            request.StartDate.Date,
            request.EndDate.Date,
            quote.TotalDays,
            equipment.DailyRate,
            equipment.SecurityDeposit,
            quote.RentalAmount,
            quote.DepositAmount,
            orderReference,
            contractText);
        var snapshotToken = _snapshotProtector.Protect(
            JsonSerializer.Serialize(snapshot),
            TimeSpan.FromMinutes(30));

        return Ok(new QuoteResponse
        {
            DailyRate = equipment.DailyRate,
            Days = quote.TotalDays,
            Subtotal = quote.RentalAmount,
            Deposit = quote.DepositAmount,
            Total = quote.TotalDue,
            AgreementText = contractText,
            SnapshotToken = snapshotToken
        });
    }

    [HttpPost]
    public async Task<ActionResult<BookingOrderDto>> CreateBooking(
        CreateBookingRequest request,
        CancellationToken cancellationToken)
    {
        if (!request.AcceptTerms)
        {
            return BadRequest(new { message = "You must accept the rental agreement before booking." });
        }

        if (string.IsNullOrWhiteSpace(request.SnapshotToken))
        {
            return BadRequest(new { message = "A valid booking snapshot token is required." });
        }

        BookingReviewSnapshot? snapshot;
        try
        {
            var protectedJson = _snapshotProtector.Unprotect(request.SnapshotToken, out _);
            snapshot = JsonSerializer.Deserialize<BookingReviewSnapshot>(protectedJson);
        }
        catch (CryptographicException)
        {
            return BadRequest(new { message = "The booking review expired or is invalid. Request a new quote." });
        }
        catch (JsonException)
        {
            return BadRequest(new { message = "The booking review is invalid. Request a new quote." });
        }

        if (snapshot is null || snapshot.RenterUserId != CurrentUserId())
        {
            return BadRequest(new { message = "The booking review does not belong to the current renter." });
        }

        var result = await _booking.CreateBookingAsync(snapshot, DescribeDevice());
        if (!result.Succeeded)
        {
            return Conflict(new { message = result.Error });
        }

        var order = await _context.RentalOrders
            .AsNoTracking()
            .Include(rentalOrder => rentalOrder.Equipment)
            .Include(rentalOrder => rentalOrder.Company)
            .Include(rentalOrder => rentalOrder.RentalAgreement)
            .FirstAsync(rentalOrder => rentalOrder.OrderId == result.Order!.OrderId, cancellationToken);

        return CreatedAtAction(nameof(GetMine), null, MapOrder(order));
    }

    [HttpGet("my", Name = nameof(GetMine))]
    public async Task<ActionResult<IReadOnlyList<BookingOrderDto>>> GetMine(CancellationToken cancellationToken)
    {
        await _booking.ExpireStaleOrdersAsync();
        var userId = CurrentUserId();
        var orders = await _context.RentalOrders
            .AsNoTracking()
            .Where(order => order.RenterUserId == userId)
            .Include(order => order.Equipment)
            .Include(order => order.Company)
            .Include(order => order.RentalAgreement)
            .OrderByDescending(order => order.CreatedAt)
            .ToListAsync(cancellationToken);

        return Ok(orders.Select(MapOrder).ToList());
    }

    [HttpPost("{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id, CancellationToken cancellationToken)
    {
        var userId = CurrentUserId();
        var orderExists = await _context.RentalOrders
            .AnyAsync(order => order.OrderId == id && order.RenterUserId == userId, cancellationToken);
        if (!orderExists)
        {
            return NotFound();
        }

        if (!await _booking.CancelPendingOrderAsync(id, userId))
        {
            return Conflict(new { message = "That booking is no longer pending and cannot be cancelled." });
        }

        return NoContent();
    }

    private int CurrentUserId()
    {
        var userIdClaim = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!int.TryParse(userIdClaim, out var userId))
        {
            throw new InvalidOperationException("The authenticated renter token has no valid user identifier.");
        }

        return userId;
    }

    private string DescribeDevice()
    {
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown IP";
        var agent = Request.Headers.UserAgent.ToString();
        return string.IsNullOrWhiteSpace(agent) ? ip : $"{ip} | {agent}";
    }

    private static BookingOrderDto MapOrder(RentalOrder order) => new()
    {
        OrderId = order.OrderId,
        OrderReference = order.OrderReference,
        EquipmentId = order.EquipmentId,
        EquipmentName = order.Equipment.Name,
        EquipmentImageUrl = order.Equipment.ImageUrl,
        CompanyName = order.Company.CompanyName,
        Quantity = order.Quantity,
        StartDate = order.StartDate,
        EndDate = order.EndDate,
        TotalDays = order.TotalDays,
        TotalAmount = order.TotalAmount,
        Status = order.OrderStatus,
        ExpiresAt = order.ExpiresAt,
        AgreementText = order.RentalAgreement?.ContractSnapshotText,
        RenterAccepted = order.RentalAgreement?.RenterAccepted,
        AcceptedAt = order.RentalAgreement?.AcceptedAt
    };
}
