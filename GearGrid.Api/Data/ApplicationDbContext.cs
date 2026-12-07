using GearGrid.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace GearGrid.Data;

public class ApplicationDbContext : DbContext
{
    public ApplicationDbContext(DbContextOptions<ApplicationDbContext> options)
        : base(options)
    {
    }

    public DbSet<User> Users => Set<User>();
    public DbSet<Company> Companies => Set<Company>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Equipment> Equipment => Set<Equipment>();
    public DbSet<RentalOrder> RentalOrders => Set<RentalOrder>();
    public DbSet<RentalAgreement> RentalAgreements => Set<RentalAgreement>();
    public DbSet<RecoveryCode> RecoveryCodes => Set<RecoveryCode>();
    public DbSet<SecurityAuditLog> SecurityAuditLogs => Set<SecurityAuditLog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        base.OnModelCreating(modelBuilder);

        modelBuilder.Entity<User>()
            .HasIndex(user => user.Email)
            .IsUnique();

        modelBuilder.Entity<RentalOrder>()
            .HasIndex(order => order.OrderReference)
            .IsUnique();

        // Existing rows get their own random stamp when the column is added.
        modelBuilder.Entity<User>()
            .Property(user => user.SecurityStamp)
            .HasDefaultValueSql("CONVERT(nvarchar(64), REPLACE(CONVERT(nvarchar(36), NEWID()), '-', ''))");

        modelBuilder.Entity<SecurityAuditLog>().HasIndex(entry => entry.OccurredAtUtc);
        modelBuilder.Entity<SecurityAuditLog>().HasIndex(entry => new { entry.UserId, entry.OccurredAtUtc });

        modelBuilder.Entity<RecoveryCode>()
            .HasOne(code => code.User)
            .WithMany(user => user.RecoveryCodes)
            .HasForeignKey(code => code.UserId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<Company>()
            .HasOne(company => company.Owner)
            .WithOne(user => user.Company)
            .HasForeignKey<Company>(company => company.OwnerUserId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<Company>()
            .HasOne(company => company.VerifiedByAdmin)
            .WithMany()
            .HasForeignKey(company => company.VerifiedByAdminId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<RentalOrder>()
            .HasOne(order => order.Renter)
            .WithMany(user => user.RentalOrders)
            .HasForeignKey(order => order.RenterUserId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<RentalOrder>()
            .HasOne(order => order.Company)
            .WithMany(company => company.RentalOrders)
            .HasForeignKey(order => order.CompanyId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<RentalOrder>()
            .HasOne(order => order.Equipment)
            .WithMany(equipment => equipment.RentalOrders)
            .HasForeignKey(order => order.EquipmentId)
            .OnDelete(DeleteBehavior.Restrict);

        modelBuilder.Entity<RentalOrder>()
            .HasOne(order => order.RentalAgreement)
            .WithOne(agreement => agreement.RentalOrder)
            .HasForeignKey<RentalAgreement>(agreement => agreement.OrderId)
            .OnDelete(DeleteBehavior.Restrict);

        // Timestamps are written as UTC but SQL Server datetime2 does not store DateTimeKind, so values
        // read back as Unspecified and serialize without a "Z". Mark them UTC on read so clients parse
        // them correctly. Calendar dates (RentalOrder.StartDate/EndDate) are deliberately left alone.
        var utc = new ValueConverter<DateTime, DateTime>(
            value => value,
            value => DateTime.SpecifyKind(value, DateTimeKind.Utc));
        var nullableUtc = new ValueConverter<DateTime?, DateTime?>(
            value => value,
            value => value.HasValue ? DateTime.SpecifyKind(value.Value, DateTimeKind.Utc) : value);

        modelBuilder.Entity<User>().Property(user => user.CreatedAt).HasConversion(utc);
        modelBuilder.Entity<User>().Property(user => user.LockoutEndUtc).HasConversion(nullableUtc);
        modelBuilder.Entity<RecoveryCode>().Property(code => code.CreatedAt).HasConversion(utc);
        modelBuilder.Entity<RecoveryCode>().Property(code => code.UsedAt).HasConversion(nullableUtc);
        modelBuilder.Entity<SecurityAuditLog>().Property(entry => entry.OccurredAtUtc).HasConversion(utc);
        modelBuilder.Entity<Company>().Property(company => company.CreatedAt).HasConversion(utc);
        modelBuilder.Entity<Company>().Property(company => company.VerifiedAt).HasConversion(nullableUtc);
        modelBuilder.Entity<RentalOrder>().Property(order => order.CreatedAt).HasConversion(utc);
        modelBuilder.Entity<RentalOrder>().Property(order => order.ExpiresAt).HasConversion(nullableUtc);
        modelBuilder.Entity<RentalAgreement>().Property(agreement => agreement.AcceptedAt).HasConversion(utc);
    }
}
