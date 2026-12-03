import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Placeholder landing page for the foundation branch; replaced by the real home in its feature branch. */
@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  protected readonly statuses = ['Pending', 'Approved', 'Active', 'Completed', 'Rejected', 'Cancelled', 'Expired'];
}
