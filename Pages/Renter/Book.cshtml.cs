using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using GearGrid.Data;
using GearGrid.Models;
using GearGrid.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace GearGrid.Pages.Renter;

[Authorize(Roles = "Renter")]
public class BookModel : PageModel
{
    private readonly ApplicationDbContext _context;
    private readonly BookingService _booking;

    public BookModel(ApplicationDbContext context, BookingService booking)
    {
        _context = context;
        _booking = booking;
    }

    [BindProperty]
    public BookingInput Input { get; set; } = new();

    public Equipment Item { get; private set; } = null!;

    /// <summary>Set once the dates and quantity pass validation; the page then shows the agreement step.</summary>
    public BookingQuote? Quote { get; private set; }

    public int UnitsAvailable { get; private set; }

    public string ContractPreview { get; private set; } = string.Empty;

    public class BookingInput
    {
        [Required, DataType(DataType.Date), Display(Name = "Start date")]
        public DateTime StartDate { get; set; } = DateTime.Today.AddDays(1);

        [Required, DataType(DataType.Date), Display(Name = "End date")]
        public DateTime EndDate { get; set; } = DateTime.Today.AddDays(1);

        [Range(1, 10000)]
        public int Quantity { get; set; } = 1;

        [Display(Name = "I have read and accept the rental agreement")]
        public bool AcceptTerms { get; set; }
    }

    public async Task<IActionResult> OnGetAsync(int id)
    {
        return await LoadItemAsync(id) ? Page() : NotFound();
    }

    /// <summary>Step 1 → 2: check the request and show the priced agreement.</summary>
    public async Task<IActionResult> OnPostReviewAsync(int id)
    {
        if (!await LoadItemAsync(id))
        {
            return NotFound();
        }

        if (ModelState.IsValid)
        {
            await TryBuildQuoteAsync();
        }

        return Page();
    }

    /// <summary>Step 2 → 1: keep the entered values and go back to editing them.</summary>
    public async Task<IActionResult> OnPostEditAsync(int id)
    {
        if (!await LoadItemAsync(id))
        {
            return NotFound();
        }

        ModelState.Clear();
        return Page();
    }

    /// <summary>Step 2: create the order and agreement.</summary>
    public async Task<IActionResult> OnPostConfirmAsync(int id)
    {
        if (!await LoadItemAsync(id))
        {
            return NotFound();
        }

        if (!ModelState.IsValid || !await TryBuildQuoteAsync())
        {
            return Page();
        }

        if (!Input.AcceptTerms)
        {
            ModelState.AddModelError("Input.AcceptTerms", "You need to accept the rental agreement to book.");
            return Page();
        }

        var result = await _booking.CreateBookingAsync(
            id, CurrentUserId(), Input.Quantity, Input.StartDate, Input.EndDate, DescribeDevice());

        if (!result.Succeeded)
        {
            Quote = null; // send the renter back to step 1 to adjust
            ModelState.AddModelError(string.Empty, result.Error!);
            return Page();
        }

        TempData["Message"] = $"Booking {result.Order!.OrderReference} sent to {Item.Company.CompanyName}. You'll see their response here.";
        return RedirectToPage("/Renter/Orders/Details", new { id = result.Order.OrderId });
    }

    private async Task<bool> LoadItemAsync(int id)
    {
        var item = await _booking.BookableEquipment()
            .AsNoTracking()
            .Include(e => e.Company)
            .Include(e => e.Category)
            .FirstOrDefaultAsync(e => e.EquipmentId == id);

        if (item is null)
        {
            return false;
        }

        Item = item;
        return true;
    }

    private async Task<bool> TryBuildQuoteAsync()
    {
        var error = BookingService.ValidateRequest(Input.StartDate, Input.EndDate, Input.Quantity, DateTime.Today);
        if (error is not null)
        {
            ModelState.AddModelError(string.Empty, error);
            return false;
        }

        UnitsAvailable = await _booking.GetUnitsAvailableAsync(Item, Input.StartDate, Input.EndDate);
        if (Input.Quantity > UnitsAvailable)
        {
            ModelState.AddModelError("Input.Quantity", UnitsAvailable == 0
                ? "No units are free for those dates. Try different dates."
                : $"Only {UnitsAvailable} unit(s) are free for those dates.");
            return false;
        }

        Quote = BookingService.Quote(Item, Input.Quantity, Input.StartDate, Input.EndDate);

        var renter = await _context.Users.AsNoTracking().FirstAsync(u => u.UserId == CurrentUserId());
        ContractPreview = BookingService.BuildContractText(
            Item, renter, Input.Quantity, Input.StartDate.Date, Input.EndDate.Date, Quote, "(reference issued on confirmation)");
        return true;
    }

    private int CurrentUserId() => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private string DescribeDevice()
    {
        var ip = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown IP";
        var agent = Request.Headers.UserAgent.ToString();
        return string.IsNullOrWhiteSpace(agent) ? ip : $"{ip} | {agent}";
    }
}
