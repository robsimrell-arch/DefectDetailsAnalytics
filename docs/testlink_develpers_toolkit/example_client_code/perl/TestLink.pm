# PFS4::TestLink is dependant on IO::Socket::SSL, and IO::Socket::SSL is 
# dependant on Net::SSLeay.  My best guess is that IO::Socket::SSL 1.956 and 
# Net::SSLeay 1.59 are the first versions of those modules that support TLS1.2. 
# I not absolutely sure that is true, so I'm not requiring those as the minimum 
# versions for those modules, but if someone is having problems with getting 
# this module to work for them, that is most likely the problem.   

package PFS4::TestLink;

use 5.000;
use strict;

require Exporter;
use vars qw($VERSION @ISA @EXPORT @EXPORT_OK %EXPORT_TAGS);
@ISA = qw(Exporter);

# Items to export into callers namespace by default. Note: do not export
# names by default without a very good reason. Use EXPORT_OK instead.
# Do not simply export all your public functions/methods/constants.

# This allows declaration	use PFS4::TestLink ':all';
# If you do not need this, moving things directly into @EXPORT or @EXPORT_OK
# will save memory.
%EXPORT_TAGS = ( 'all' => [ qw(pfs_send_request $host) ] );
@EXPORT_OK = ( @{ $EXPORT_TAGS{'all'} } );
@EXPORT = qw(pfs_send_request $host);

$VERSION = '2.00';

#use IO::Socket::SSL 1.956; # qw(debug3);
#use Net::SSLeay 1.59;
use IO::Socket::SSL; # qw(debug3);
use vars qw($host $CR $LF $CRLF);

$CR = "\015";
$LF = "\012";
$CRLF = "$CR$LF";

sub pfs_send_request {
	my ($requestData) = @_;
	my ($request, $socket);
	
	if (ref($requestData)) {
		$request = join("\n", map {"$_=$requestData->{$_}"} keys %{$requestData});
	} else {
		$request = $requestData;
	}
	$request =~ s/\n*$/\n\n/;
	$request =~ s/\n/$CRLF/g;
	
  $socket = new IO::Socket::SSL (
      PeerAddr        => $host,
      PeerPort        => 50000,
      Proto           => 'tcp',
      Timeout         => 5,
      SSL_version     => 'TLSv12',
      SSL_verify_mode => SSL_VERIFY_NONE,
  );
	
  unless ($socket) {
    my $failMessage = "Socket Error: Unable to connect to Server";
    if ($SSL_ERROR) {
      $failMessage .= "\n" . $SSL_ERROR;
    }
    return $failMessage;
  }
	
	$socket->autoflush(1);
	print $socket $request;
	
	my $response = '';
	{
		local ($/) = $LF;
		while (<$socket>) {
			s/$CR?$LF/\n/;
			$response .= $_;
		}
	}
	
	if ($response) {
		return $response;
	} else { 
		return "Socket Error: No response returned from server";
	}
}


1;
__END__
=head1 NAME
PFS4::TestLink - Perl extension for calling the PFS4 Testlink procedures

=head1 SYNOPSIS
  use PFS4::TestLink 2.00;
  
  # assign the name of the testlink server to the exported $host variable
  $host = 'test.link.server';
  
  # the request can be a string
  $request  = "REQUEST_TYPE=PfsVerifyUserInput\n";
  $request .= "DATABASE=PFSXXP4\n";
  $request .= "PRODUCTION_ORDER=JOBONTHEFLOOR\n";
  $request .= "OPERATION_CODE=TEST\n";
  $request .= "USER_ID=login\n";
  $request .= "PASSWORD=secret\n";
  $response = pfs_send_request($request);
  unless ($response =~ /^OK/) {
    die "PFS Login failed:\n$response";
  }
  print "PFS Login OK\n";
  
  # or the request can be an hash ref
  $request = {
    'REQUEST_TYPE'     => 'PfsQuery',
    'DATABASE'         => 'PFSXXP4',
    'PRODUCTION_ORDER' => 'JOBONTHEFLOOR',
    'OPERATION_CODE'   => 'TEST',
    'USER_ID'          => 'login',
    'PASSWORD'         => 'secret',
    'SERIAL_NUM'       => 'ABC123',
  };
  $response = pfs_send_request($request);
  unless ($response =~ /^OK/) {
    die "PFS Query failed:\n$response";
  }
  print "PFS Query OK\n";
  

=head1 DESCRIPTION
The PFS4::TestLink module provides a subroutine for accessing the remote 
procedure calls of the PFS4 Testlink server service


=head1 INSTALLATION
This module is pure perl and requires no special installation procedures.
Create a directory within one of perl's @INC paths called 'PFS4' and 
copy the 'TestLink.pm' file into the directory.

=head2 EXPORT
<response> = pfs_send_request(<request>);

request   - A string containing a properly formatted PFS4 TestLink request 
            message as defined in the Testlink Developers Guide. 
            
            $request = "<parameter>=<value>\n<parameter>=<value>\n<etc...>";
            
            OR 
            
            A hash reference containing the required parmeter/value pairs where 
            the keys of the hash are the testlink parameters and the values of 
            the hash are the testlink values.  
            
            $request = {
                '<parameter>' => '<value>',
                '<parameter>' => '<value>',
                '<parameter>' => '<value>',
                 < etc... >
            };

response  - A string that will be populated with the response returned from the 
            server.

The exported function formats the request, connects with the server, sends the 
request, and receives the response.  The response is returned to the calling 
program.


=head1 REVISION HISTORY
Version 1.00 - Initial release. 
        2.00 - Updated to support secure sockets.

=head1 SEE ALSO
IO::Socket::SSL

=head1 AUTHOR
Ron Wantock, E<lt>ron.wantock@bench.comE<gt>

=head1 COPYRIGHT AND LICENSE
Copyright (C) 2020 by Benchmark Electronics Inc.

This library is free software; you can redistribute it and/or modify
it under the same terms as Perl itself


=cut
